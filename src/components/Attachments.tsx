import { useRef } from "react";
import { FilePlus, Trash2, FileText } from "lucide-react";
import type { Attachment } from "../types";
import { generateId } from "../utils";

// ─── Document preview ───────────────────────────────────────────
// Attachments are stored as base64 `data:` URLs. Browsers only render
// certain types natively (PDF, images, audio/video) — everything else
// (docx, xlsx, zip, …) must be downloaded. Opening a `data:` URL in a
// new tab is inconsistent, so we convert renderable types to a Blob URL
// for the browser's built-in viewer, and force a download otherwise.
const PREVIEWABLE_RE = /^(application\/pdf|image\/|video\/|audio\/)/;

export function openAttachment(data: string | undefined, name: string) {
  if (!data) return;
  const mime = data.split(";")[0].split(":")[1] ?? ""; // e.g. application/pdf
  if (PREVIEWABLE_RE.test(mime)) {
    const b64 = data.split(",")[1];
    if (!b64) return;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, "_blank");
    // Release the object URL once it has been consumed by the viewer.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (win) win.focus();
  } else {
    const a = document.createElement("a");
    a.href = data;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
}

export function attachmentLinkHandlers(att: Attachment) {
  return {
    href: att.data || "#",
    onClick: (e: React.MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openAttachment(att.data, att.name);
    },
  };
}


export function useAttachmentHelpers(
  items: Attachment[] | undefined,
  setItems: (items: Attachment[]) => void
) {
  const fileRef = useRef<HTMLInputElement>(null);

  const addFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const input = e.target;
    const reader = new FileReader();
    reader.onload = () => {
      const attachment: Attachment = {
        id: generateId(),
        name: file.name,
        type: file.type,
        size: file.size,
        data: reader.result as string,
      };
      setItems([...(items || []), attachment]);
      // Reset the input so the same file can be selected again
      input.value = "";
    };
    reader.onerror = () => {
      console.error("[Attachments] Failed to read file:", file.name);
      input.value = "";
    };
    reader.readAsDataURL(file);
  };

  const removeFile = (id: string) => {
    setItems((items || []).filter((a) => a.id !== id));
  };

  return { fileRef, addFile, removeFile };
}

export function AttachmentList({
  items,
  onRemove,
  editable,
}: {
  items?: Attachment[];
  onRemove?: (id: string) => void;
  editable?: boolean;
}) {
  if (!items?.length) return null;
  return (
    <div className="file-list">
      {items.map((att) => (
        <div className="file-row" key={att.id}>
          <FileText size={14} />
          <a {...attachmentLinkHandlers(att)} className="link" title={att.name}>
            {att.name} ({formatBytes(att.size)})
          </a>
          {editable && onRemove && (
            <button
              className="icon-btn danger"
              onClick={() => onRemove(att.id)}
              title="Remove"
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function AttachmentUploader({
  fileRef,
  onChange,
  label = "Add document",
}: {
  fileRef: React.RefObject<HTMLInputElement | null>;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  label?: string;
}) {
  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="*/*"
        onChange={onChange}
        style={{ display: "none" }}
      />
      <button
        type="button"
        className="btn-secondary"
        onClick={() => fileRef.current?.click()}
      >
        <FilePlus size={14} /> {label}
      </button>
    </>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}
