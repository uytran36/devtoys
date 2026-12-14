(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const tools = {
    json: { title: "JSON Formatter", badge: "FORMATTER", description: "Biến JSON khó đọc thành cấu trúc rõ ràng. Gọn gàng, chính xác, trong tích tắc." },
    sql: { title: "SQL Formatter", badge: "POSTGRESQL", description: "Truy vấn phức tạp, trình bày đơn giản. Định dạng SQL dành cho PostgreSQL." },
    compare: { title: "Text Comparer", badge: "COMPARE", description: "Tìm điều khác biệt. So sánh hai văn bản và xem chính xác những dòng đã thay đổi." },
    convert: { title: "Convert Text", badge: "CONVERTER", description: "Đúng tên, đúng kiểu. Chuyển đổi cách viết ngay trong ô nhập với một lần nhấn." },
    escape: { title: "Escape / Unescape", badge: "ENCODER", description: "Xử lý ký tự đặc biệt dễ dàng. Escape và khôi phục văn bản cho JSON, HTML hoặc URL." },
    dummy: { title: "Dummy Text", badge: "GENERATOR", description: "Văn bản mẫu theo số ký tự hoặc số từ bạn chọn. Lorem ipsum sẵn sàng để dán vào bản thiết kế." }
  };
  const fields = {
    json: ["json-input", "json-output"],
    sql: ["sql-input", "sql-output"],
    compare: ["compare-before", "compare-after"],
    convert: ["convert-input"],
    escape: ["escape-input", "escape-output"],
    dummy: ["dummy-output"]
  };
  const examples = {
    json: '{"project":"DevToys","version":"1.0.0","private":true,"tools":["JSON Formatter","SQL Formatter","Text Comparer"],"settings":{"theme":"dark","indent":2},"message":"Hello, developer!"}',
    sql: "with active_users as (select id, name, email from users where active = true) select u.name, u.email, count(o.id) as order_count from active_users u left join orders o on o.user_id = u.id where o.created_at >= now() - interval '30 days' group by u.name, u.email order by order_count desc limit 10;",
    compare: ['const project = "DevToys";\nconst version = "1.0.0";\nconst tools = 3;\n\nconsole.log(project);', 'const project = "DevToys";\nconst version = "1.1.0";\nconst tools = 5;\nconst isPrivate = true;\n\nconsole.log(project);'],
    convert: "hello wonderful world\ngetHTTPResponse\nngười dùng mới",
    escape: 'Hello, "developer"!\n<div class="greeting">Xin chào & welcome</div>'
  };
  let currentTool = "json";
  let toastTimer;
  const realtimeTimers = {};
  const announceTimers = {};
  const announcedMessages = {};
  const convertHistory = [];
  const HIGHLIGHT_LIMIT = 200000;
  // Input overlay re-tokenizes on every keystroke, so it stops coloring much earlier than the debounced output.
  const OVERLAY_LIMIT = 50000;
  const tokenizers = { json: text => DevToys.tokenizeJSON(text), sql: text => DevToys.highlightSQL(text) };
  const highlightRefreshers = new Map();
  const narrowDiff = window.matchMedia("(max-width: 720px)");
  const diffHeads = {
    unified: [["Cũ"], ["Mới"], ["Thay đổi", true], ["Nội dung"]],
    split: [["Dòng cũ", true], ["Văn bản gốc"], ["Dòng mới", true], ["Văn bản mới"]]
  };
  let diffView = "split";
  let lastCompare = null;

  function renderTokens(target, text, lang) {
    if (!text) { target.replaceChildren(); return; }
    const tokenize = tokenizers[lang];
    if (!tokenize || text.length > HIGHLIGHT_LIMIT) { target.textContent = text; return; }
    const fragment = document.createDocumentFragment();
    for (const token of tokenize(text)) {
      if (token.type === "whitespace") {
        fragment.append(token.text);
        continue;
      }
      const span = document.createElement("span");
      span.className = token.type === "bracket" ? `tok-bracket tok-bracket-d${token.depth % 3}` : `tok-${token.type}`;
      span.textContent = token.text;
      fragment.append(span);
    }
    target.replaceChildren(fragment);
  }

  function selectContents(element) {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  // Lets the highlighted <pre> output behave like a read-only textarea for shared helpers.
  for (const element of document.querySelectorAll(".code-view")) {
    Object.defineProperty(element, "value", {
      get() { return element.textContent; },
      set(text) { renderTokens(element, String(text ?? ""), element.dataset.lang); }
    });
    Object.defineProperty(element, "readOnly", { value: true });
    element.addEventListener("keydown", event => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        selectContents(element);
      }
    });
  }

  // Highlighted <pre> sits under a transparent-text textarea; both must wrap and scroll identically.
  for (const overlay of document.querySelectorAll(".code-overlay")) {
    const textarea = overlay.querySelector("textarea");
    const highlight = overlay.querySelector(".code-highlight");
    const content = document.createElement("span");
    content.className = "code-highlight-content";
    highlight.append(content);
    const syncScroll = () => {
      content.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`;
    };
    const syncSize = () => {
      highlight.style.width = `${textarea.clientWidth}px`;
      highlight.style.height = `${textarea.clientHeight}px`;
      syncScroll();
    };
    const refresh = () => {
      const text = textarea.value;
      const plain = text.length > OVERLAY_LIMIT;
      overlay.classList.toggle("plain", plain);
      if (plain) content.replaceChildren();
      else {
        renderTokens(content, text, textarea.dataset.lang);
        // A trailing newline only gets its own line box in the <pre> when followed by content.
        if (text.endsWith("\n")) content.append(" ");
      }
      syncSize();
    };
    textarea.addEventListener("input", refresh);
    textarea.addEventListener("scroll", syncScroll);
    new ResizeObserver(syncSize).observe(textarea);
    highlightRefreshers.set(textarea.id, refresh);
    refresh();
  }

  function updateStats(id) {
    const value = $(id).value;
    const stats = document.querySelector(`[data-stats="${id}"]`);
    if (stats) stats.textContent = `${value.length.toLocaleString("vi-VN")} ký tự · ${value ? value.split("\n").length.toLocaleString("vi-VN") : 0} dòng`;
  }

  function setValue(id, value) {
    $(id).value = value;
    highlightRefreshers.get(id)?.();
    updateStats(id);
  }

  function feedback(tool, message = "", error = false) {
    const element = $(`${tool}-feedback`);
    if (element.textContent !== message) element.textContent = message;
    element.classList.toggle("error", error);
  }

  function toast(message, error = false) {
    clearTimeout(toastTimer);
    $("toast").textContent = message;
    $("toast").classList.toggle("error", error);
    $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, error ? 6000 : 3000);
  }

  function invalidate(tool) {
    feedback(tool);
    if (tool === "escape") setValue("escape-output", "");
    if (tool === "compare") {
      lastCompare = null;
      $("diff-card").hidden = true;
      $("diff-body").replaceChildren();
      $("diff-summary").replaceChildren();
    }
  }

  function route() {
    const requested = location.hash.slice(1);
    currentTool = Object.hasOwn(tools, requested) ? requested : "json";
    for (const name of Object.keys(tools)) $(`panel-${name}`).hidden = name !== currentTool;
    document.querySelectorAll("[data-tool]").forEach(link => {
      const active = link.dataset.tool === currentTool;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    const tool = tools[currentTool];
    $("page-title").textContent = tool.title;
    $("page-badge").textContent = tool.badge;
    $("page-description").textContent = tool.description;
    $("breadcrumb-current").textContent = tool.title;
    document.title = `DevToys — ${tool.title}`;
  }

  function setJSONState(text, success = false) {
    $("json-state").textContent = text;
    $("json-state").classList.toggle("success", success);
  }

  // Realtime feedback: success/empty and the first error are announced at once; later error updates
  // are shown silently and only announced after the input has been idle for a second.
  function realtimeFeedback(tool, message = "", error = false) {
    clearTimeout(announceTimers[tool]);
    const element = $(`${tool}-feedback`);
    if (!error || !element.classList.contains("error")) {
      element.setAttribute("aria-live", "polite");
      feedback(tool, message, error);
      announcedMessages[tool] = message;
      return;
    }
    element.setAttribute("aria-live", "off");
    feedback(tool, message, true);
    announceTimers[tool] = setTimeout(() => {
      element.setAttribute("aria-live", "polite");
      if (announcedMessages[tool] === message) return;
      // Re-write so the now-polite live region reports the current message.
      element.textContent = "";
      element.textContent = message;
      announcedMessages[tool] = message;
    }, 1000);
  }

  // Realtime formatting: errors keep the last good output (dimmed) instead of clearing it.
  function runRealtime(tool, format, success, failure, onResult) {
    clearTimeout(realtimeTimers[tool]);
    const output = $(`${tool}-output`);
    if (!$(`${tool}-input`).value.trim()) {
      if (output.value) setValue(`${tool}-output`, "");
      output.classList.remove("stale");
      realtimeFeedback(tool);
      onResult?.(null);
      return;
    }
    try {
      const result = format();
      if (output.value !== result) setValue(`${tool}-output`, result);
      output.classList.remove("stale");
      realtimeFeedback(tool, success);
      onResult?.(true);
    } catch (error) {
      output.classList.toggle("stale", Boolean(output.value));
      realtimeFeedback(tool, `${failure}: ${error.message}`, true);
      onResult?.(false);
    }
  }

  function runJSON() {
    const minify = $("json-minify").checked;
    runRealtime("json",
      () => DevToys.formatJSON($("json-input").value, $("json-indent").value, minify),
      minify ? "Đã rút gọn JSON." : "Đã định dạng JSON.",
      "Không thể xử lý JSON",
      ok => setJSONState(ok === null ? "Chờ đầu vào" : ok ? "✓ JSON hợp lệ" : "Đầu vào không hợp lệ", ok === true));
  }

  function runSQL() {
    runRealtime("sql",
      () => DevToys.formatSQL($("sql-input").value, $("sql-indent").value, $("sql-uppercase").checked),
      "Đã định dạng SQL. Truy vấn không được thực thi hoặc kiểm tra cú pháp đầy đủ.",
      "Không thể định dạng SQL");
  }

  const realtimeRunners = { json: runJSON, sql: runSQL };
  function scheduleRealtime(tool) {
    clearTimeout(realtimeTimers[tool]);
    clearTimeout(announceTimers[tool]);
    realtimeTimers[tool] = setTimeout(realtimeRunners[tool], 150);
  }

  const splitLines = text => text === "" ? [] : text.replace(/\r\n?/g, "\n").split("\n");

  function fillDiffText(cell, text, segments) {
    if (!text) return;
    if (!segments) { cell.textContent = text; return; }
    for (const segment of segments) {
      if (!segment.changed) { cell.append(segment.text); continue; }
      const span = document.createElement("span");
      span.className = "diff-word";
      span.textContent = segment.text;
      cell.append(span);
    }
  }

  function unifiedDiffRows({ rows, removedWords, addedWords }) {
    const fragment = document.createDocumentFragment();
    let beforeLine = 0;
    let afterLine = 0;
    for (const row of rows) {
      if (row.type !== "added") beforeLine++;
      if (row.type !== "removed") afterLine++;
      const tr = document.createElement("tr");
      tr.className = row.type;
      const oldNumber = row.type === "added" ? "" : String(beforeLine);
      const newNumber = row.type === "removed" ? "" : String(afterLine);
      const sign = row.type === "added" ? "+" : row.type === "removed" ? "−" : " ";
      for (const value of [oldNumber, newNumber, sign]) {
        const td = document.createElement("td");
        td.textContent = value;
        tr.append(td);
      }
      const content = document.createElement("td");
      const segments = row.type === "removed" ? removedWords.get(beforeLine) : row.type === "added" ? addedWords.get(afterLine) : null;
      fillDiffText(content, row.text, segments);
      tr.append(content);
      fragment.append(tr);
    }
    return fragment;
  }

  function srOnly(label) {
    const span = document.createElement("span");
    span.className = "sr-only";
    span.textContent = label;
    return span;
  }

  function splitDiffRows({ pairs, beforeLines, afterLines }) {
    const fragment = document.createDocumentFragment();
    for (const pair of pairs) {
      const tr = document.createElement("tr");
      for (const [side, lines, segments] of [[pair.left, beforeLines, pair.words?.left], [pair.right, afterLines, pair.words?.right]]) {
        const number = document.createElement("td");
        const text = document.createElement("td");
        number.className = "diff-num";
        text.className = "diff-text";
        if (!side) {
          number.classList.add("empty");
          text.classList.add("empty");
          number.append(srOnly("Không có dòng"));
        } else {
          if (side.type !== "same") {
            number.classList.add(side.type);
            text.classList.add(side.type);
            number.append(srOnly(side.type === "removed" ? "Xóa dòng " : "Thêm dòng "));
          }
          number.append(String(side.line));
          // compareTexts keeps only the original text of "same" rows; show each side's own line.
          fillDiffText(text, lines[side.line - 1], segments);
        }
        tr.append(number, text);
      }
      fragment.append(tr);
    }
    return fragment;
  }

  function renderDiff() {
    $("diff-view-toggle").hidden = narrowDiff.matches;
    if (!lastCompare) return;
    const view = narrowDiff.matches ? "unified" : diffView;
    const table = $("diff-table");
    table.className = `diff-table ${view}`;
    const headRow = document.createElement("tr");
    for (const [label, srOnly] of diffHeads[view]) {
      const th = document.createElement("th");
      th.scope = "col";
      if (srOnly) {
        const span = document.createElement("span");
        span.className = "sr-only";
        span.textContent = label;
        th.append(span);
      } else th.textContent = label;
      headRow.append(th);
    }
    table.tHead.replaceChildren(headRow);
    $("diff-body").replaceChildren(view === "split" ? splitDiffRows(lastCompare) : unifiedDiffRows(lastCompare));
  }

  function runCompare() {
    invalidate("compare");
    try {
      const before = $("compare-before").value;
      const after = $("compare-after").value;
      const rows = DevToys.compareTexts(before, after, $("compare-whitespace").checked);
      const added = rows.filter(row => row.type === "added").length;
      const removed = rows.filter(row => row.type === "removed").length;
      const removedWords = new Map();
      const addedWords = new Map();
      const pairs = DevToys.pairDiffRows(rows).map(pair => {
        if (pair.left?.type !== "removed" || pair.right?.type !== "added") return pair;
        const words = DevToys.diffWords(pair.left.text, pair.right.text);
        if (!words) return pair;
        removedWords.set(pair.left.line, words.left);
        addedWords.set(pair.right.line, words.right);
        return { ...pair, words };
      });
      lastCompare = { rows, pairs, removedWords, addedWords, beforeLines: splitLines(before), afterLines: splitLines(after) };
      renderDiff();
      for (const [className, label] of [["diff-added", `+ ${added} thêm`], ["diff-removed", `− ${removed} xóa`]]) {
        const span = document.createElement("span");
        span.className = className;
        span.textContent = label;
        $("diff-summary").append(span);
      }
      $("diff-card").hidden = false;
      feedback("compare", added || removed
        ? `Tìm thấy khác biệt: ${added} dòng thêm và ${removed} dòng xóa.`
        : `Hai văn bản giống nhau${$("compare-whitespace").checked ? " khi bỏ qua khoảng trắng đầu/cuối dòng" : ""}.`);
    } catch (error) {
      feedback("compare", error.message, true);
    }
  }

  function runConvert(mode) {
    try {
      const original = $("convert-input").value;
      if (!original.trim()) throw new Error("Vui lòng nhập văn bản cần chuyển đổi.");
      const result = DevToys.convertCase(original, mode);
      if (result !== original) {
        convertHistory.push(original);
        if (convertHistory.length > 20) convertHistory.shift();
      }
      setValue("convert-input", result);
      $("convert-undo").disabled = convertHistory.length === 0;
      feedback("convert", `Đã chuyển sang ${{ snake: "snake_case", camel: "camelCase", pascal: "PascalCase" }[mode]}.`);
    } catch (error) {
      feedback("convert", error.message, true);
    }
  }

  function runEscape(unescape = false) {
    invalidate("escape");
    try {
      setValue("escape-output", DevToys.transformEscape($("escape-input").value, $("escape-mode").value, unescape));
      feedback("escape", unescape ? "Đã unescape văn bản." : "Đã escape văn bản.");
    } catch (error) {
      feedback("escape", `Không thể ${unescape ? "unescape" : "escape"}: ${error.message}`, true);
    }
  }

  function runDummy() {
    feedback("dummy");
    const unit = $("dummy-unit").value;
    const count = $("dummy-count").valueAsNumber;
    try {
      setValue("dummy-output", DevToys.generateDummyText(unit, count));
      feedback("dummy", `Đã tạo ${count.toLocaleString("vi-VN")} ${unit === "words" ? "từ" : "ký tự"}.`);
    } catch (error) {
      setValue("dummy-output", "");
      feedback("dummy", error.message, true);
    }
  }

  document.querySelectorAll("textarea:not([readonly])").forEach(textarea => {
    textarea.addEventListener("input", () => {
      updateStats(textarea.id);
      const tool = Object.keys(fields).find(name => fields[name].includes(textarea.id));
      if (realtimeRunners[tool]) { scheduleRealtime(tool); return; }
      invalidate(tool);
      if (tool === "convert") {
        convertHistory.length = 0;
        $("convert-undo").disabled = true;
      }
    });
  });

  function insertText(textarea, text, start, end) {
    textarea.setSelectionRange(start, end);
    if (!document.execCommand?.("insertText", false, text)) {
      textarea.setRangeText(text, start, end, "end");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  for (const [inputId, indentId] of [["json-input", "json-indent"], ["sql-input", "sql-indent"]]) {
    const textarea = $(inputId);
    let escapePressed = false;
    textarea.addEventListener("keydown", event => {
      if (event.key === "Escape") { escapePressed = true; return; }
      // Esc then Tab still moves focus, so keyboard users are not trapped.
      if (event.key !== "Tab" || escapePressed || event.ctrlKey || event.metaKey || event.altKey) { escapePressed = false; return; }
      event.preventDefault();
      const indentValue = $(indentId).value;
      const indent = indentValue === "tab" ? "\t" : " ".repeat(Number(indentValue));
      const { value, selectionStart, selectionEnd } = textarea;
      const multiline = value.slice(selectionStart, selectionEnd).includes("\n");
      if (!event.shiftKey && !multiline) {
        insertText(textarea, indent, selectionStart, selectionEnd);
        return;
      }
      const blockStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
      const blockEnd = multiline && value[selectionEnd - 1] === "\n" ? selectionEnd - 1 : selectionEnd;
      const lines = value.slice(blockStart, blockEnd).split("\n");
      const removed = [];
      const updated = lines.map(line => {
        if (!event.shiftKey) return indent + line;
        const match = line.match(indent === "\t" ? /^(\t| {1,4})/ : new RegExp(`^ {1,${indent.length}}|^\\t`));
        removed.push(match ? match[0].length : 0);
        return match ? line.slice(match[0].length) : line;
      });
      const replacement = updated.join("\n");
      if (replacement === lines.join("\n")) return;
      insertText(textarea, replacement, blockStart, blockEnd);
      const firstDelta = event.shiftKey ? -Math.min(removed[0], selectionStart - blockStart) : indent.length;
      const newStart = Math.max(blockStart, selectionStart + firstDelta);
      const newEnd = selectionEnd + (replacement.length - lines.join("\n").length);
      textarea.setSelectionRange(newStart, Math.max(newStart, newEnd));
    });
  }

  document.querySelectorAll("[data-clear]").forEach(button => {
    button.addEventListener("click", () => {
      const tool = button.dataset.clear;
      fields[tool].forEach(id => setValue(id, ""));
      if (realtimeRunners[tool]) realtimeRunners[tool]();
      else invalidate(tool);
      if (tool === "convert") { convertHistory.length = 0; $("convert-undo").disabled = true; }
      $(fields[tool][0]).focus();
    });
  });

  document.querySelectorAll("[data-sample]").forEach(button => {
    button.addEventListener("click", () => {
      const tool = button.dataset.sample;
      const inputFields = fields[tool].filter(id => !$(id).readOnly);
      if (inputFields.some(id => $(id).value) && !confirm("Thay nội dung hiện tại bằng ví dụ mẫu?")) return;
      if (realtimeRunners[tool]) {
        setValue(inputFields[0], examples[tool]);
        realtimeRunners[tool]();
        return;
      }
      invalidate(tool);
      if (tool === "compare") examples.compare.forEach((value, index) => setValue(inputFields[index], value));
      else setValue(inputFields[0], examples[tool]);
      if (tool === "convert") { convertHistory.length = 0; $("convert-undo").disabled = true; }
      feedback(tool, "Đã tải ví dụ. Nhấn nút xử lý để xem kết quả.");
    });
  });

  document.querySelectorAll("[data-copy]").forEach(button => {
    button.addEventListener("click", async () => {
      const field = $(button.dataset.copy);
      if (!field.value) { toast("Chưa có nội dung để sao chép.", true); return; }
      try {
        if (!navigator.clipboard?.writeText) throw new Error("Trình duyệt không hỗ trợ clipboard trong ngữ cảnh này.");
        await navigator.clipboard.writeText(field.value);
        toast("Đã sao chép vào clipboard.");
      } catch (error) {
        field.focus();
        if (typeof field.select === "function") field.select();
        else selectContents(field);
        toast(`Không thể sao chép tự động: ${error.message} Nội dung đã được chọn; hãy nhấn Ctrl/Cmd+C.`, true);
      }
    });
  });

  $("json-minify").addEventListener("change", () => {
    $("json-indent").disabled = $("json-minify").checked;
    runJSON();
  });
  $("compare-run").addEventListener("click", runCompare);
  document.querySelectorAll("[data-diff-view]").forEach(button => button.addEventListener("click", () => {
    diffView = button.dataset.diffView;
    document.querySelectorAll("[data-diff-view]").forEach(other => other.setAttribute("aria-pressed", String(other === button)));
    renderDiff();
  }));
  $("diff-body").addEventListener("mousedown", event => {
    const cell = event.target instanceof Element ? event.target.closest("td.diff-text") : null;
    const table = $("diff-table");
    if (cell && (cell.cellIndex === 1 || cell.cellIndex === 3)) table.dataset.select = cell.cellIndex === 1 ? "left" : "right";
    else delete table.dataset.select;
  });
  // Multi-row selections: copy one line per row from a single text column, so blank lines survive
  // and the other side / line numbers never leak in.
  $("diff-body").addEventListener("copy", event => {
    const selection = getSelection();
    if (!selection.rangeCount || !event.clipboardData) return;
    const range = selection.getRangeAt(0);
    const rows = [...$("diff-body").rows].filter(row => range.intersectsNode(row));
    if (rows.length < 2) return;
    const table = $("diff-table");
    const split = table.classList.contains("split");
    const column = split ? (table.dataset.select === "right" ? 3 : 1) : 3;
    const lines = [];
    for (const row of rows) {
      const cell = row.cells[column];
      if (!cell || cell.classList.contains("empty")) continue;
      const part = document.createRange();
      part.selectNodeContents(cell);
      if (cell.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
      if (cell.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
      lines.push(part.toString());
    }
    event.clipboardData.setData("text/plain", lines.join("\n"));
    event.preventDefault();
  });
  narrowDiff.addEventListener("change", renderDiff);
  renderDiff();
  $("escape-run").addEventListener("click", () => runEscape());
  $("unescape-run").addEventListener("click", () => runEscape(true));
  $("dummy-run").addEventListener("click", runDummy);
  $("dummy-count").addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); runDummy(); }
  });
  document.querySelectorAll("[data-case]").forEach(button => button.addEventListener("click", () => runConvert(button.dataset.case)));
  $("convert-undo").addEventListener("click", () => {
    if (!convertHistory.length) return;
    setValue("convert-input", convertHistory.pop());
    $("convert-undo").disabled = convertHistory.length === 0;
    feedback("convert", "Đã hoàn tác chuyển đổi.");
  });
  $("escape-use-output").addEventListener("click", () => {
    if (!$("escape-output").value) { feedback("escape", "Chưa có kết quả để dùng làm đầu vào.", true); return; }
    setValue("escape-input", $("escape-output").value);
    invalidate("escape");
  });
  $("json-indent").addEventListener("change", runJSON);
  $("sql-indent").addEventListener("change", runSQL);
  $("sql-uppercase").addEventListener("change", runSQL);
  $("compare-whitespace").addEventListener("change", () => invalidate("compare"));
  $("escape-mode").addEventListener("change", () => {
    invalidate("escape");
    const mode = $("escape-mode").value;
    $("escape-output-label").textContent = $("escape-mode").selectedOptions[0].textContent;
    $("escape-help").textContent = {
      json: "JSON string: escape nội dung chuỗi, không thêm cặp dấu ngoặc kép bên ngoài. Unescape nhận nội dung theo cùng quy ước.",
      html: "HTML: hỗ trợ &amp;, &lt;, &gt;, &quot;, &apos;, &nbsp; và mã số Unicode (&#39;, &#x1F600;). Chỉ giải mã một lớp, không thực thi HTML.",
      url: "URL component: dùng encodeURIComponent / decodeURIComponent, không phải toàn bộ URL. Dấu + được giữ nguyên khi unescape, không chuyển thành dấu cách."
    }[mode];
  });
  $("theme-toggle").addEventListener("click", () => {
    const light = document.documentElement.dataset.theme !== "light";
    document.documentElement.dataset.theme = light ? "light" : "dark";
    $("theme-toggle").setAttribute("aria-label", `Chuyển sang giao diện ${light ? "tối" : "sáng"}`);
  });
  document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      if (currentTool === "compare") { event.preventDefault(); runCompare(); }
      else if (currentTool === "escape") { event.preventDefault(); runEscape(); }
      else if (currentTool === "dummy") { event.preventDefault(); runDummy(); }
    }
  });
  window.addEventListener("hashchange", route);
  route();
})();
