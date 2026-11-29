import TagSettings from "discourse/components/tag-settings";
import { ajax } from "discourse/lib/ajax";
import { popupAjaxError } from "discourse/lib/ajax-error";
import { apiInitializer } from "discourse/lib/api";
import getURL, { getURLWithCDN } from "discourse/lib/get-url";

const fields = ["logo", "banner"];

function makeField(kind, current) {
  const row = document.createElement("fieldset");
  const label = document.createElement("legend");
  label.textContent = kind === "logo" ? "Tag logo (optional)" : "Tag banner (optional)";
  const preview = document.createElement("img");
  preview.alt = "";
  preview.style.cssText = "display:block;max-width:100%;max-height:100px;margin-bottom:8px";
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp,image/gif";
  input.setAttribute("aria-label", label.textContent);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn btn-default";
  remove.textContent = "Remove";
  row.append(label, preview, input, remove);
  let draft, localURL, uploadedId;
  function show(url) {
    preview.style.display = url ? "block" : "none";
    if (url) { preview.src = url; } else { preview.removeAttribute("src"); }
    remove.hidden = !url;
  }
  function revoke() { if (localURL) URL.revokeObjectURL(localURL); localURL = null; }
  input.onchange = () => {
    const file = input.files[0];
    if (!file) return;
    revoke();
    draft = file;
    uploadedId = undefined;
    localURL = URL.createObjectURL(file);
    show(localURL);
  };
  remove.onclick = () => {
    revoke();
    input.value = "";
    draft = current ? null : undefined;
    uploadedId = undefined;
    show(null);
  };
  show(current && getURLWithCDN(current));
  return {
    row, revoke,
    async value() {
      if (!draft) return draft;
      if (uploadedId) return uploadedId;
      const body = new FormData();
      body.append("upload_type", "m8_tag_artwork");
      body.append("file", draft);
      const response = await fetch(getURL("/uploads.json"), {
        method: "POST", credentials: "same-origin", body,
        headers: { "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')?.content || "", Accept: "application/json" },
      });
      const result = await response.json();
      if (!response.ok || !result.id) throw new Error(result.errors?.join?.(", ") || result.message || "Image upload failed.");
      uploadedId = result.id;
      return uploadedId;
    },
  };
}

export default apiInitializer((api) => {
  let panel;
  function dispose() {
    if (!panel) return;
    panel.controls.forEach((control) => control.revoke());
    panel.root.remove();
    panel.root.remove();
    panel = null;
  }
  function sync() {
    const match = location.pathname.match(/\/tag\/[^/]+\/(\d+)\/edit(?:\/general)?\/?$/);
    const form = document.querySelector(".tag-settings #save-tag")?.closest("form");
    if (!form || !match) { dispose(); return; }
    if (panel?.form === form && panel.id === match[1]) return;
    dispose();
    const root = document.createElement("div");
    const status = document.createElement("p");
    status.textContent = "Loading tag artwork…";
    root.append(status);
    const synonyms = form.querySelector('[data-name="synonyms"], .mini-tag-chooser')?.closest(".form-kit__field");
    const anchor = synonyms || form.querySelector("#save-tag")?.parentElement;
    if (anchor && anchor !== form && form.contains(anchor)) anchor.before(root); else form.append(root);
    const view = { root, form, id: match[1], controls: [] };
    panel = view;
    ajax("/tag/" + view.id + "/info.json").then(({ tag_info }) => {
      if (panel !== view) return;
      view.controls = fields.map(kind => makeField(kind, tag_info.m8_artwork?.[kind]));
      root.replaceChildren(...view.controls.map(control => control.row));
    }).catch(() => {
      if (panel === view) status.textContent = "Could not load tag artwork. Refresh to retry.";
    });
  }

  // The core form has no field outlet. Extend its save action so artwork travels
  // in the same settings request as the name, slug, description and synonyms.
  const proto = TagSettings.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, "save");
  if (!original || (!original.get && typeof original.value !== "function")) return;
  Object.defineProperty(proto, "save", {
    configurable: true,
    get() {
      const editor = this;
      const save = original.get ? original.get.call(editor) : original.value.bind(editor);
      return async function (data) {
        const view = panel;
        if (!view || view.id !== String(editor.args.tag.id) || !view.controls.length) return save(data);
        const changes = {};
        view.controls.forEach(({ row }) => { row.disabled = true; });
        try {
          for (const [index, control] of view.controls.entries()) {
            const value = await control.value();
            if (value !== undefined) changes[fields[index]] = value;
          }
          if (view === panel) await save(Object.keys(changes).length ? { ...data, m8_artwork: changes } : data);
        } catch (error) {
          if (error.jqXHR) popupAjaxError(error); else window.alert(error.message);
        } finally {
          view.controls.forEach(({ row }) => { row.disabled = false; });
        }
      };
    },
  });
  api.onAppEvent("tag-info:updated", (id) => {
    if (panel?.id === String(id)) { panel.root.remove(); dispose(); sync(); }
  });
  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; sync(); });
  }
  const observer = new MutationObserver(schedule);
  api.onPageChange(() => {
    observer.disconnect();
    if (/\/tag\/[^/]+\/\d+\/edit(?:\/general)?\/?$/.test(location.pathname)) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
    schedule();
  });
});
