
// msgactions.js
/* Menu titik 3 (Select / Edit / Delete) untuk pesan milik sendiri.
   Dipakai oleh room.js dan dashboard.js. Panggilan ke server ada di callback onEdit / onDelete. */
const MsgActions = (() => {
  "use strict";
  const ICON_DOTS = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
  let cfg, menuEl, menuRow = null, menuBtn = null, barEl, barCount, barDel;
  let selecting = false, dlgOpen = false;
  const selected = new Set();

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const rowById = (id) => cfg.stream.querySelector('.msg[data-id="' + CSS.escape(id) + '"]');

  /* ---------- Dialog (edit / konfirmasi) ---------- */
  function dialog(o) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const app = document.querySelector(".app");
      const modal = el("div", "modal");
      const bg = el("div", "modal-bg");
      const dlg = el("div", "dialog edit");

      dlg.setAttribute("role", "dialog");
      dlg.setAttribute("aria-modal", "true");
      dlg.append(el("h2", null, o.title));

      if (o.text) dlg.append(el("p", "dlg-lead", o.text));

      let ta = null;

      if (o.value !== undefined) {
        ta = el("textarea", "edit-area");
        ta.value = o.value;
        ta.maxLength = 2000;
        ta.rows = 4;
        ta.setAttribute("aria-label", "Message text");
        dlg.append(ta);
      }

      const act = el("div", "dlg-actions");
      const no = el("button", "btn-ghost", "Cancel");
      no.type = "button";

      const ok = el(
        "button",
        o.danger ? "btn-danger" : "btn-primary",
        o.yes
      );
      ok.type = "button";

      act.append(no, ok);
      dlg.append(act);
      modal.append(bg, dlg);
      document.body.append(modal);

      if (app) app.inert = true;

      document.documentElement.classList.add("modal-open");
      dlgOpen = true;

      requestAnimationFrame(() => {
        modal.classList.add("open");
        (ta || ok).focus();

        if (ta) {
          ta.setSelectionRange(ta.value.length, ta.value.length);
        }
      });

      const close = (res) => {
        document.removeEventListener("keydown", onKey, true);
        modal.classList.remove("open");

        if (app) app.inert = false;

        document.documentElement.classList.remove("modal-open");
        dlgOpen = false;

        setTimeout(() => modal.remove(), 500);

        if (prev && document.contains(prev)) prev.focus();

        resolve(res);
      };

      const submit = () => {
        if (ta && !ta.value.trim()) {
          ta.focus();
          return;
        }

        close({
          value: ta ? ta.value.trim() : null
        });
      };

      const onKey = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close(null);
        } else if (
          e.key === "Enter" &&
          ta &&
          (e.ctrlKey || e.metaKey)
        ) {
          e.preventDefault();
          submit();
        } else if (e.key === "Tab") {
          const items = [ta, no, ok].filter(Boolean);
          const first = items[0];
          const last = items[items.length - 1];

          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };

      document.addEventListener("keydown", onKey, true);

      no.addEventListener("click", () => close(null));
      bg.addEventListener("click", () => close(null));
      ok.addEventListener("click", submit);
    });
  }

  /* ---------- Edit & delete ---------- */
  function markEdited(row) {
    const time = row.querySelector(".time");

    if (!time || time.querySelector(".edited")) return;

    time.append(
      document.createTextNode(" · "),
      el("span", "edited", "Edited")
    );
  }

  function applyEdit(id, text, name) {
    const row = rowById(id);

    if (!row || (name && row.dataset.name !== name)) return false;

    const t = row.querySelector(".txt, .caption");

    if (!t) return false;

    t.textContent = text;
    markEdited(row);

    return true;
  }

  function applyDelete(ids, name) {
    for (const id of ids) {
      const row = rowById(id);

      if (!row || (name && row.dataset.name !== name)) continue;

      const n = el("div", "note");
      n.append(el("span", null, "This message was deleted"));

      row.replaceWith(n);
      selected.delete(id);
    }

    updateBar();
  }

  async function openEdit(row) {
    const t = row.querySelector(".txt, .caption");

    if (!t) return;

    const res = await dialog({
      title: "Edit message",
      value: t.textContent,
      yes: "Save"
    });

    if (!res || res.value === t.textContent) return;

    applyEdit(row.dataset.id, res.value, row.dataset.name);

    cfg.onEdit(row.dataset.id, res.value);
  }

  async function confirmDelete(ids) {
    if (!ids.length) return;

    const res = await dialog({
      title: ids.length === 1
        ? "Delete this message?"
        : "Delete " + ids.length + " messages?",
      text: "This can't be undone.",
      yes: "Delete",
      danger: true
    });

    if (!res) return;

    applyDelete(ids, null);
    cfg.onDelete(ids);

    if (selecting) exitSelect();
  }

  /* ---------- Select mode ---------- */
  function updateBar() {
    barCount.textContent = selected.size;
    barDel.disabled = selected.size === 0;
  }

  function toggle(row, force) {
    const id = row.dataset.id;
    const on = force !== undefined ? force : !selected.has(id);

    if (on) selected.add(id);
    else selected.delete(id);

    row.classList.toggle("selected", on);

    updateBar();
  }

  function enterSelect(row) {
    selecting = true;

    cfg.stream.classList.add("selecting");
    barEl.classList.add("show");

    toggle(row, true);
  }

  function exitSelect() {
    selecting = false;

    cfg.stream.classList.remove("selecting");
    barEl.classList.remove("show");

    selected.forEach((id) => {
      const r = rowById(id);

      if (r) r.classList.remove("selected");
    });

    selected.clear();

    updateBar();
  }

  /* ---------- Menu ---------- */
  function openMenu(row, btn) {
    closeMenu();

    menuRow = row;
    menuBtn = btn;

    btn.setAttribute("aria-expanded", "true");

    menuEl.querySelector('[data-act="edit"]').disabled =
      row.dataset.editable !== "1";

    menuEl.hidden = false;

    const r = btn.getBoundingClientRect();
    const w = menuEl.offsetWidth;
    const h = menuEl.offsetHeight;

    const left = Math.min(
      Math.max(8, r.right - w),
      innerWidth - w - 8
    );

    let top = r.bottom + 6;

    if (top + h > innerHeight - 8) {
      top = Math.max(8, r.top - h - 6);
    }

    menuEl.style.left = left + "px";
    menuEl.style.top = top + "px";

    menuEl.querySelector("button:not(:disabled)").focus();
  }

  function closeMenu(focusBack) {
    if (!menuRow) return;

    const btn = menuBtn;

    menuRow = null;
    menuBtn = null;

    menuEl.hidden = true;

    if (btn) {
      btn.setAttribute("aria-expanded", "false");

      if (focusBack && document.contains(btn)) {
        btn.focus();
      }
    }
  }

  function decorate(row, opts) {
    const brow = row.querySelector(".brow");

    if (!brow) return;

    row.dataset.mine = "1";
    row.dataset.editable = opts && opts.editable ? "1" : "0";

    const b = el("button", "m-more");

    b.type = "button";
    b.setAttribute("aria-haspopup", "menu");
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-label", "Message actions");

    b.innerHTML = ICON_DOTS;

    b.addEventListener("click", (e) => {
      e.stopPropagation();

      if (menuRow === row) {
        closeMenu(true);
      } else {
        openMenu(row, b);
      }
    });

    brow.append(b);

    const c = el("span", "m-check");
    c.setAttribute("aria-hidden", "true");

    row.append(c);
  }

  function init(o) {
    cfg = o;

    menuEl = el("div", "m-menu");
    menuEl.setAttribute("role", "menu");
    menuEl.hidden = true;

    [["select", "Select"], ["edit", "Edit"], ["delete", "Delete"]]
      .forEach(([a, t]) => {
        const b = el(
          "button",
          a === "delete" ? "danger" : "",
          t
        );

        b.type = "button";
        b.setAttribute("role", "menuitem");
        b.dataset.act = a;

        menuEl.append(b);
      });

    menuEl.addEventListener("click", (e) => {
      const it = e.target.closest("[data-act]");

      if (!it || it.disabled || !menuRow) return;

      const row = menuRow;
      const act = it.dataset.act;

      closeMenu();

      if (act === "select") enterSelect(row);
      else if (act === "edit") openEdit(row);
      else confirmDelete([row.dataset.id]);
    });

    document.body.append(menuEl);

    barEl = el("div", "sel-bar");
    barEl.setAttribute("role", "toolbar");
    barEl.setAttribute("aria-label", "Selected messages");

    const label = el("span");
    barCount = el("b", null, "0");

    label.append(barCount, " selected");

    const cancel = el("button", "btn-ghost", "Cancel");
    cancel.type = "button";

    barDel = el("button", "btn-danger", "Delete");
    barDel.type = "button";
    barDel.disabled = true;

    cancel.addEventListener("click", exitSelect);

    barDel.addEventListener("click", () => {
      confirmDelete([...selected]);
    });

    barEl.append(label, cancel, barDel);

    document.body.append(barEl);

    cfg.stream.addEventListener("click", (e) => {
      if (!selecting) return;

      const row = e.target.closest(".msg");

      if (!row || row.dataset.mine !== "1") return;

      e.preventDefault();

      toggle(row);
    });

    document.addEventListener("pointerdown", (e) => {
      if (
        menuRow &&
        !menuEl.contains(e.target) &&
        !e.target.closest(".m-more")
      ) {
        closeMenu();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || dlgOpen) return;

      if (menuRow) closeMenu(true);
      else if (selecting) exitSelect();
    });

    window.addEventListener("resize", () => closeMenu());

    cfg.chat.addEventListener(
      "scroll",
      () => closeMenu(),
      { passive: true }
    );
  }

  return {
    init,
    decorate,
    markEdited,
    applyEdit,
    applyDelete
  };
})();
