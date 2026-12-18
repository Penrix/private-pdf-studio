"use strict";

const $ = (id) => document.getElementById(id);
const statusMsg = $("statusMsg");

let mergeFiles = [];
let splitFile = null;
let splitPageCount = 0;
let imgFiles = [];

function setStatus(text) {
  statusMsg.textContent = text;
}

function downloadBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function wireDropzone(zone, input, onFiles) {
  zone.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    if (input.files?.length) onFiles(Array.from(input.files));
    input.value = "";
  });
  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("dragover");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("dragover");
    if (e.dataTransfer.files?.length) onFiles(Array.from(e.dataTransfer.files));
  });
}

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.tab;
    ["merge", "split", "img2pdf"].forEach((name) => {
      $(`panel-${name}`).hidden = name !== target;
    });
  });
});

// ---- MERGE ----
function renderMergeList() {
  const list = $("mergeList");
  list.innerHTML = "";
  mergeFiles.forEach((f, idx) => {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${idx + 1}. ${f.name} (${(f.size / 1024).toFixed(1)} KB)`;
    const btns = document.createElement("div");
    btns.className = "mini";

    const up = document.createElement("button");
    up.textContent = "↑";
    up.disabled = idx === 0;
    up.onclick = () => {
      [mergeFiles[idx - 1], mergeFiles[idx]] = [mergeFiles[idx], mergeFiles[idx - 1]];
      renderMergeList();
    };

    const down = document.createElement("button");
    down.textContent = "↓";
    down.disabled = idx === mergeFiles.length - 1;
    down.onclick = () => {
      [mergeFiles[idx + 1], mergeFiles[idx]] = [mergeFiles[idx], mergeFiles[idx + 1]];
      renderMergeList();
    };

    const rm = document.createElement("button");
    rm.textContent = "✕";
    rm.onclick = () => {
      mergeFiles.splice(idx, 1);
      renderMergeList();
    };

    btns.append(up, down, rm);
    li.append(label, btns);
    list.appendChild(li);
  });
  $("mergeBtn").disabled = mergeFiles.length < 2;
}

wireDropzone($("mergeDrop"), $("mergeInput"), (files) => {
  const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf") || f.type === "application/pdf");
  mergeFiles.push(...pdfs);
  renderMergeList();
  setStatus(`Loaded ${mergeFiles.length} PDF(s) for merging.`);
});

$("mergeClear").onclick = () => {
  mergeFiles = [];
  renderMergeList();
  setStatus("Merge list cleared.");
};

$("mergeBtn").onclick = async () => {
  if (mergeFiles.length < 2) return;
  try {
    setStatus("Merging PDFs locally...");
    const merged = await window.PDFLib.PDFDocument.create();
    for (const file of mergeFiles) {
      const buf = await file.arrayBuffer();
      const src = await window.PDFLib.PDFDocument.load(buf);
      const copied = await merged.copyPages(src, src.getPageIndices());
      copied.forEach((p) => merged.addPage(p));
    }
    const bytes = await merged.save();
    downloadBytes(bytes, "merged.pdf");
    setStatus(`Done! Merged ${mergeFiles.length} PDFs (${merged.getPageCount()} pages).`);
  } catch (err) {
    setStatus(`Merge error: ${err.message}`);
  }
};

// ---- SPLIT / EXTRACT ----
function parsePageRanges(spec, maxPages) {
  const pages = [];
  const seen = new Set();
  for (const part of spec.split(",")) {
    const clean = part.trim();
    if (!clean) continue;
    const range = clean.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      let a = parseInt(range[1], 10);
      let b = parseInt(range[2], 10);
      const step = a <= b ? 1 : -1;
      for (let p = a; step > 0 ? p <= b : p >= b; p += step) {
        if (p >= 1 && p <= maxPages && !seen.has(p)) {
          seen.add(p);
          pages.push(p - 1);
        }
      }
    } else if (/^\d+$/.test(clean)) {
      const p = parseInt(clean, 10);
      if (p >= 1 && p <= maxPages && !seen.has(p)) {
        seen.add(p);
        pages.push(p - 1);
      }
    }
  }
  return pages;
}

wireDropzone($("splitDrop"), $("splitInput"), async (files) => {
  const file = files[0];
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    const doc = await window.PDFLib.PDFDocument.load(buf);
    splitFile = file;
    splitPageCount = doc.getPageCount();
    $("splitInfo").hidden = false;
    $("splitInfo").textContent = `Selected: ${file.name} — ${splitPageCount} pages`;
    $("pageRanges").value = splitPageCount > 1 ? `1-${Math.min(2, splitPageCount)}` : "1";
    $("splitExtractBtn").disabled = false;
    $("splitBurstBtn").disabled = false;
    setStatus(`Loaded ${file.name} (${splitPageCount} pages).`);
  } catch (err) {
    setStatus(`Failed to load PDF: ${err.message}`);
  }
});

$("splitExtractBtn").onclick = async () => {
  if (!splitFile) return;
  try {
    const indices = parsePageRanges($("pageRanges").value, splitPageCount);
    if (!indices.length) {
      setStatus("No valid page numbers found in range.");
      return;
    }
    const src = await window.PDFLib.PDFDocument.load(await splitFile.arrayBuffer());
    const out = await window.PDFLib.PDFDocument.create();
    const copied = await out.copyPages(src, indices);
    copied.forEach((p) => out.addPage(p));
    downloadBytes(await out.save(), `extracted_${splitFile.name}`);
    setStatus(`Extracted ${indices.length} page(s) locally.`);
  } catch (err) {
    setStatus(`Extract error: ${err.message}`);
  }
};

$("splitBurstBtn").onclick = async () => {
  if (!splitFile) return;
  try {
    const src = await window.PDFLib.PDFDocument.load(await splitFile.arrayBuffer());
    const base = splitFile.name.replace(/\.pdf$/i, "");
    for (let i = 0; i < src.getPageCount(); i++) {
      const out = await window.PDFLib.PDFDocument.create();
      const [page] = await out.copyPages(src, [i]);
      out.addPage(page);
      const bytes = await out.save();
      setTimeout(() => downloadBytes(bytes, `${base}_page_${i + 1}.pdf`), i * 300);
    }
    setStatus(`Exporting ${src.getPageCount()} individual page PDFs...`);
  } catch (err) {
    setStatus(`Split error: ${err.message}`);
  }
};

// ---- IMAGES TO PDF ----
function renderImgList() {
  const list = $("imgList");
  list.innerHTML = "";
  imgFiles.forEach((f, idx) => {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${idx + 1}. ${f.name} (${(f.size / 1024).toFixed(1)} KB)`;
    const btns = document.createElement("div");
    btns.className = "mini";
    const rm = document.createElement("button");
    rm.textContent = "✕";
    rm.onclick = () => {
      imgFiles.splice(idx, 1);
      renderImgList();
    };
    btns.appendChild(rm);
    li.append(label, btns);
    list.appendChild(li);
  });
  $("imgBtn").disabled = imgFiles.length < 1;
}

wireDropzone($("imgDrop"), $("imgInput"), (files) => {
  const imgs = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
  imgFiles.push(...imgs);
  renderImgList();
  setStatus(`Loaded ${imgFiles.length} image(s).`);
});

$("imgClear").onclick = () => {
  imgFiles = [];
  renderImgList();
  setStatus("Image list cleared.");
};

async function imageToPngOrJpgBytes(file) {
  if (file.type === "image/jpeg" || file.type === "image/png") {
    return { kind: file.type, bytes: await file.arrayBuffer() };
  }
  const url = URL.createObjectURL(file);
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d").drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
  return { kind: "image/png", bytes: await blob.arrayBuffer() };
}

$("imgBtn").onclick = async () => {
  if (!imgFiles.length) return;
  try {
    setStatus("Building PDF from images locally...");
    const pdf = await window.PDFLib.PDFDocument.create();
    const fitMode = $("pageFit").value;

    for (const file of imgFiles) {
      const { kind, bytes } = await imageToPngOrJpgBytes(file);
      const embedded = kind === "image/jpeg" ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
      const w = embedded.width;
      const h = embedded.height;

      if (fitMode === "native") {
        const page = pdf.addPage([w, h]);
        page.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
      } else {
        const a4w = w > h ? 841.89 : 595.28;
        const a4h = w > h ? 595.28 : 841.89;
        const scale = Math.min((a4w - 40) / w, (a4h - 40) / h, 1);
        const dw = w * scale;
        const dh = h * scale;
        const page = pdf.addPage([a4w, a4h]);
        page.drawImage(embedded, { x: (a4w - dw) / 2, y: (a4h - dh) / 2, width: dw, height: dh });
      }
    }
    downloadBytes(await pdf.save(), "images.pdf");
    setStatus(`Created PDF with ${imgFiles.length} page(s).`);
  } catch (err) {
    setStatus(`Image-to-PDF error: ${err.message}`);
  }
};
