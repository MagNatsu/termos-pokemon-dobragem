const DATA_FILE = "data.json";
const $ = function (selector, root) { return (root || document).querySelector(selector); };

function catalogColumns(nameField, label, translationField = "portuguese") {
  return {
    fields: [nameField, translationField, "clips", "bulbapedia"],
    labels: [label, "Dobragem", "Excerto", "Bulbapedia"],
    clipField: "clips"
  };
}

const CATALOGS = {
  moves: {
    body: "#moves-body",
    ...catalogColumns("attack", "Ataque"),
    count: "#result-count",
    shell: "#moves-table-shell",
    empty: "#moves-empty-state",
    stat: "#stat-moves",
    noun: "ataques"
  },
  items: {
    body: "#items-body",
    ...catalogColumns("item", "Item"),
    count: "#items-result-count",
    shell: "#items-table-shell",
    empty: "#items-empty-state",
    stat: "#stat-items",
    noun: "itens"
  },
  abilities: {
    body: "#abilities-body",
    ...catalogColumns("ability", "Habilidade", "heard"),
    count: "#abilities-result-count",
    shell: "#abilities-table-shell",
    empty: "#abilities-empty-state",
    stat: "#stat-abilities",
    noun: "habilidades"
  }
};

const state = {
  catalogs: { moves: [], items: [], abilities: [] },
  totalClips: 0,
  toastTimer: null
};

function splitTableLine(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(function (cell) {
    return cell.trim();
  });
}

function isTableDivider(line) {
  return /^\|\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim());
}

function safeExternalLink(url) {
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch (error) {
    return null;
  }
}

function audioURL(markdownURL) {
  try {
    const parsed = new URL(markdownURL, window.location.href);
    const segments = decodeURIComponent(parsed.pathname).split("/").filter(Boolean);
    const snippetFolder = segments.lastIndexOf("snippets");
    if (snippetFolder < 0 || snippetFolder !== segments.length - 2) return null;
    const filename = segments[snippetFolder + 1];
    if (!filename || !filename.toLowerCase().endsWith(".m4a")) return null;
    return new URL("snippets/" + encodeURIComponent(filename), document.baseURI).href;
  } catch (error) {
    return null;
  }
}

function appendInline(parent, source) {
  const pattern = /\[([^\]]+)\]\((?:<([^>]+)>|([^)]+))\)|<br\s*\/?>|\x60([^\x60]+)\x60|\*\*([^*]+)\*\*/gi;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    if (match.index > cursor) {
      let text = source.slice(cursor, match.index);
      if (parent.classList && parent.classList.contains("clip-list")) text = text.replace(/\s*·\s*/g, "");
      if (text) parent.appendChild(document.createTextNode(text));
    }
    if (match[1] !== undefined) {
      const label = match[1];
      const url = (match[2] || match[3] || "").trim();
      const resolvedAudio = /\.m4a(?:[?#].*)?$/i.test(url) ? audioURL(url) : null;
      if (resolvedAudio) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "clip-button";
        button.dataset.audio = resolvedAudio;
        button.dataset.label = label;
        button.title = "Ouvir " + label.replace(/^ouvir\s+/i, "");
        button.setAttribute("aria-label", button.title);
        const glyph = document.createElement("span");
        glyph.className = "play-glyph";
        glyph.setAttribute("aria-hidden", "true");
        glyph.textContent = "▶";
        button.append(glyph, document.createTextNode(label.replace(/^ouvir\s+/i, "")));
        parent.appendChild(button);
      } else {
        const safeURL = safeExternalLink(url);
        if (safeURL) {
          const anchor = document.createElement("a");
          anchor.href = safeURL;
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
          anchor.textContent = label;
          parent.appendChild(anchor);
        } else {
          parent.appendChild(document.createTextNode(label));
        }
      }
    } else if (match[4] !== undefined) {
      const code = document.createElement("code");
      code.textContent = match[4];
      parent.appendChild(code);
    } else if (match[5] !== undefined) {
      const strong = document.createElement("strong");
      strong.textContent = match[5];
      parent.appendChild(strong);
    } else {
      parent.appendChild(document.createElement("br"));
    }
    cursor = pattern.lastIndex;
  }
  if (cursor < source.length) parent.appendChild(document.createTextNode(source.slice(cursor)));
}

function addCellContent(cell, label) {
  const labelElement = document.createElement("span");
  labelElement.className = "cell-label";
  labelElement.textContent = label;
  const content = document.createElement("div");
  content.className = "cell-content";
  cell.append(labelElement, content);
  return content;
}

function distinguishEpisodeClips(list, translation) {
  const buttons = Array.from(list.querySelectorAll(".clip-button"));
  const episodes = buttons.map(button => button.textContent.slice(1).trim());
  if (new Set(episodes).size === episodes.length) return;
  const variants = new Map();
  translation.split("<br>").forEach(line => {
    const split = line.indexOf(": ");
    if (split < 0) return;
    line.slice(0, split).split(", ").forEach(code => {
      if (!variants.has(code)) variants.set(code, []);
      variants.get(code).push(line.slice(split + 2));
    });
  });
  buttons.forEach((button, index) => {
    const code = episodes[index];
    const names = variants.get(code);
    if (!names || episodes.indexOf(code) === episodes.lastIndexOf(code)) return;
    const name = names.shift();
    if (!name) return;
    button.append(document.createTextNode(" · " + name));
    button.dataset.label += " · " + name;
    button.title = "Ouvir " + code + " · " + name;
    button.setAttribute("aria-label", button.title);
  });
}

function renderCatalog(kind, records) {
  const config = CATALOGS[kind];
  state.catalogs[kind] = records;
  const body = $(config.body);
  body.replaceChildren();

  records.forEach(function (record) {
    const row = document.createElement("tr");
    config.fields.forEach(function (field, index) {
      const cell = document.createElement("td");
      const content = addCellContent(cell, config.labels[index]);
      if (field === config.clipField) {
        const clipList = document.createElement("div");
        clipList.className = "clip-list";
        appendInline(clipList, record[field] || "");
        distinguishEpisodeClips(clipList, record.portuguese || record.heard || "");
        content.appendChild(clipList);
        state.totalClips += clipList.querySelectorAll(".clip-button").length;
      } else {
        appendInline(content, record[field] || "—");
      }
      row.appendChild(cell);
    });
    row.dataset.search = Object.values(record).concat(row.textContent).join(" ").toLocaleLowerCase("pt-PT");
    body.appendChild(row);
  });

  $(config.stat).textContent = records.length.toLocaleString("pt-PT");
}

function renderMarkdownBlocks(lines, host) {
  let index = 0;
  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) { index++; continue; }

    if (/^###\s/.test(line)) {
      const heading = document.createElement("h3");
      appendInline(heading, line.replace(/^###\s+/, ""));
      host.appendChild(heading);
      index++;
      continue;
    }

    if (line.startsWith("|")) {
      const tableLines = [];
      while (index < lines.length && lines[index].trim().startsWith("|")) {
        tableLines.push(lines[index].trim());
        index++;
      }
      const useful = tableLines.filter(function (tableLine) { return !isTableDivider(tableLine); });
      if (useful.length) {
        const wrap = document.createElement("div");
        wrap.className = "archive-table-wrap";
        const table = document.createElement("table");
        table.className = "archive-table";
        useful.forEach(function (tableLine, rowIndex) {
          const cells = splitTableLine(tableLine);
          const tr = document.createElement("tr");
          cells.forEach(function (value) {
            const cell = document.createElement(rowIndex === 0 ? "th" : "td");
            appendInline(cell, value);
            tr.appendChild(cell);
          });
          if (rowIndex === 0) {
            const thead = table.tHead || table.createTHead();
            thead.appendChild(tr);
          } else {
            const tbody = table.tBodies[0] || table.createTBody();
            tbody.appendChild(tr);
          }
        });
        wrap.appendChild(table);
        host.appendChild(wrap);
      }
      continue;
    }

    if (/^[-*]\s/.test(line)) {
      const list = document.createElement("ul");
      while (index < lines.length && /^[-*]\s/.test(lines[index].trim())) {
        const item = document.createElement("li");
        appendInline(item, lines[index].trim().slice(2));
        list.appendChild(item);
        index++;
      }
      host.appendChild(list);
      continue;
    }

    const paragraph = document.createElement("p");
    appendInline(paragraph, line);
    host.appendChild(paragraph);
    index++;
  }
}

function renderArchive(sections) {
  const host = $("#archive-sections");
  const visibleNotes = new Set([
    "Inconsistências da dobragem"
  ]);
  sections.forEach(function (section) {
    if (section.title === "Dúvidas (?)" || section.title === "Chamadas identificadas" || !visibleNotes.has(section.title)) return;
    const details = document.createElement("details");
    details.className = "archive-group";
    if (section.title === "Inconsistências da dobragem") details.open = true;
    const summary = document.createElement("summary");
    summary.textContent = section.title;
    const body = document.createElement("div");
    body.className = "archive-body";
    renderMarkdownBlocks(section.lines, body);
    details.append(summary, body);
    host.appendChild(details);
  });
}

function updateFilters() {
  const query = $("#search").value.trim().toLocaleLowerCase("pt-PT");
  Object.keys(CATALOGS).forEach(function (kind) {
    const config = CATALOGS[kind];
    const rows = Array.from($(config.body).rows);
    let visible = 0;
    rows.forEach(function (row) {
      const shown = !query || (row.dataset.search || "").includes(query);
      row.hidden = !shown;
      if (shown) visible++;
    });
    $(config.count).textContent = visible.toLocaleString("pt-PT") + " de " + state.catalogs[kind].length.toLocaleString("pt-PT") + " " + config.noun;
    $(config.empty).hidden = visible > 0;
    $(config.shell).classList.toggle("is-empty", visible === 0);
  });
  $("#stat-clips").textContent = state.totalClips.toLocaleString("pt-PT");
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(function () { toast.classList.remove("show"); }, 2600);
}

function playClip(button) {
  const player = $("#audio-player");
  const dock = $("#audio-dock");
  const source = button.dataset.audio;
  if (!source) {
    showToast("Não encontrei o ficheiro deste excerto.");
    return;
  }
  const previous = $(".clip-button.is-playing");
  if (previous) previous.classList.remove("is-playing");
  button.classList.add("is-playing");
  $("#now-title").textContent = button.dataset.label.replace(/^ouvir\s+/i, "");
  const row = button.closest("tr");
  const term = row && row.cells.length
    ? row.cells[0].querySelector(".cell-content").textContent
    : "Excerto do levantamento";
  $("#now-subtitle").textContent = term;
  dock.hidden = false;
  document.body.classList.add("audio-dock-open");
  if (player.src !== new URL(source, window.location.href).href) player.src = source;
  player.load();
  const promise = player.play();
  if (promise && typeof promise.catch === "function") {
    promise.catch(function () { showToast("Não foi possível iniciar o áudio. Tenta novamente."); });
  }
}

function attachInteractions() {
  const backToTop = $("#back-to-top");
  const updateBackToTop = function () {
    backToTop.hidden = window.scrollY < 360;
  };
  window.addEventListener("scroll", updateBackToTop, { passive: true });
  updateBackToTop();
  backToTop.addEventListener("click", function () {
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    });
  });

  $("#search").addEventListener("input", updateFilters);
  $("#clear-search").addEventListener("click", function () {
    $("#search").value = "";
    updateFilters();
    $("#search").focus();
  });
  $("#moves-body").addEventListener("click", function (event) {
    const button = event.target.closest(".clip-button");
    if (button) playClip(button);
  });
  $("#items-body").addEventListener("click", function (event) {
    const button = event.target.closest(".clip-button");
    if (button) playClip(button);
  });
  $("#abilities-body").addEventListener("click", function (event) {
    const button = event.target.closest(".clip-button");
    if (button) playClip(button);
  });
  $("#archive-sections").addEventListener("click", function (event) {
    const button = event.target.closest(".clip-button");
    if (button) playClip(button);
  });
  $("#close-player").addEventListener("click", function () {
    const player = $("#audio-player");
    player.pause();
    player.removeAttribute("src");
    player.load();
    $("#audio-dock").hidden = true;
    document.body.classList.remove("audio-dock-open");
    const active = $(".clip-button.is-playing");
    if (active) active.classList.remove("is-playing");
  });
  $("#audio-player").addEventListener("error", function () {
    showToast("O excerto não está disponível neste momento.");
  });
  $("#audio-player").addEventListener("ended", function () {
    const active = $(".clip-button.is-playing");
    if (active) active.classList.remove("is-playing");
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
      event.preventDefault();
      $("#search").focus();
    }
    if (event.key === "Escape" && document.activeElement === $("#search")) {
      $("#search").value = "";
      updateFilters();
      $("#search").blur();
    }
  });
}

async function start() {
  attachInteractions();
  try {
    const response = await fetch(DATA_FILE, { cache: "no-store" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    state.totalClips = 0;
    renderCatalog("moves", data.moves || []);
    renderCatalog("items", data.items || []);
    renderCatalog("abilities", data.abilities || []);
    renderArchive(data.sections || []);
    updateFilters();
  } catch (error) {
    $("#moves-body").innerHTML = '<tr><td colspan="4" class="loading-cell">Não consegui carregar os dados do levantamento.</td></tr>';
    showToast("Erro ao carregar o snapshot de dados.");
  }
}

start();
