"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Plus,
  Search,
  Folder,
  FolderOpen,
  ArrowUpRight,
  ChevronRight,
  MoreHorizontal,
  Copy,
  Pencil,
  Trash2,
  GitBranch,
  X,
  Film,
  ArrowLeft,
  FolderInput,
} from "lucide-react";
import type { ProjectSummary } from "@/types/timeline";
import "./home.css";
import {viError} from '@/lib/vi';
async function api(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  const data = await res.json();
  if (!res.ok) throw new Error(viError(data.error ?? "Yêu cầu thất bại"));
  return data;
}
type Form = {
  mode: "new" | "child" | "rename" | "move";
  target?: ProjectSummary;
  parentId: string | null;
};
const time = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export default function Home() {
  const router = useRouter(),
    params = useSearchParams(),
    folderId = params.get("folder");
  const [projects, setProjects] = useState<ProjectSummary[]>([]),
    [loading, setLoading] = useState(true),
    [query, setQuery] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [form, setForm] = useState<Form | null>(null),
    [title, setTitle] = useState(""),
    [inherit, setInherit] = useState(true),
    [destination, setDestination] = useState("");
  async function refresh() {
    const data = await api("/api/projects");
    setProjects(data);
    setLoading(false);
  }
  useEffect(() => {
    refresh().catch((e) => {
      setError(e.message);
      setLoading(false);
    });
  }, []);
  const current = projects.find((p) => p.id === folderId),
    children = (id: string | null) => projects.filter((p) => p.parentId === id);
  function ancestors(p: ProjectSummary | undefined) {
    const result: ProjectSummary[] = [];
    const seen = new Set<string>();
    while (p && !seen.has(p.id)) {
      seen.add(p.id);
      result.unshift(p);
      p = projects.find((x) => x.id === p!.parentId);
    }
    return result;
  }
  function folder(id: string | null) {
    setQuery("");
    router.push(id ? "/?folder=" + encodeURIComponent(id) : "/");
  }
  function openForm(mode: Form["mode"], target?: ProjectSummary) {
    if (mode === "new" && current) {
      mode = "child";
      target = current;
    }
    setError("");
    setForm({
      mode,
      target,
      parentId: mode === "child" ? target!.id : folderId,
    });
    setTitle(mode === "rename" ? target!.title : "");
    setInherit(true);
    setDestination(target?.parentId ?? "");
  }
  function closeMenus() {
    document
      .querySelectorAll<HTMLDetailsElement>(".home-card-menu[open]")
      .forEach((e) => (e.open = false));
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setError("");
    try {
      if (form.mode === "rename" || form.mode === "move") {
        const p = await api(
          "/api/projects?id=" + encodeURIComponent(form.target!.id),
        );
        await api("/api/projects", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            form.mode === "rename"
              ? { ...p, title: title.trim() }
              : { ...p, parentId: destination || null },
          ),
        });
        await refresh();
        setForm(null);
      } else {
        const p = await api("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            parentId: form.parentId,
            inherit: form.mode === "child" && inherit,
          }),
        });
        router.push("/editor/" + encodeURIComponent(p.id));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function duplicate(p: ProjectSummary) {
    if (busy) return;
    closeMenus();
    setBusy(true);
    setError("");
    try {
      await api("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: p.title.slice(0, 150) + " — bản sao",
          parentId: p.parentId,
          sourceId: p.id,
        }),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(p: ProjectSummary) {
    closeMenus();
    if (
      !confirm(
        `Xóa “${p.title}”? Các dự án con sẽ được đưa lên một cấp. Tệp gốc được giữ nguyên.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await api("/api/projects?id=" + encodeURIComponent(p.id), {
        method: "DELETE",
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function tree(parentId: string | null, depth = 0): React.ReactNode {
    return children(parentId).map((p) => (
      <div key={p.id}>
        <button
          className={"tree-project " + (folderId === p.id ? "active" : "")}
          style={{ paddingLeft: 14 + depth * 14 }}
          onClick={() => folder(p.id)}
        >
          <Folder size={14} />
          <span>{p.title}</span>
          {children(p.id).length > 0 && <small>{children(p.id).length}</small>}
        </button>
        {depth < 20 && tree(p.id, depth + 1)}
      </div>
    ));
  }
  const visible = query.trim()
    ? projects.filter((p) =>
        p.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
      )
    : children(folderId);
  const breadcrumb = ancestors(current);
  return (
    <main className="project-home">
      <header className="home-header">
        <Link className="brand" href="/">
          vibe<span>studio</span>
        </Link>
        <span className="home-header-label">Không gian làm việc</span>
        <div className="top-spacer" />
        <span className="home-local">
          <i />
          Lưu trên máy này
        </span>
        <button
          className="primary"
          onClick={() => openForm("new")}
          disabled={busy}
        >
          <Plus size={15} />
          {folderId ? "Tạo dự án con" : "Tạo dự án"}
        </button>
      </header>
      <aside className="home-sidebar">
        <button
          className={"home-root " + (!folderId ? "active" : "")}
          onClick={() => folder(null)}
        >
          <FolderOpen size={16} />
          <span>Dự án</span>
          <small>{projects.length}</small>
        </button>
        <div className="tree-label">CÂY DỰ ÁN</div>
        <nav aria-label="Cây dự án">{tree(null)}</nav>
        <div className="home-sidebar-foot">
          Dự án và các biến thể,
          <br />
          cùng một chỗ.
        </div>
      </aside>
      <section className="home-content">
        <nav className="home-breadcrumb" aria-label="Đường dẫn">
          <button onClick={() => folder(null)}>Trang chủ</button>
          {breadcrumb.map((p) => (
            <span key={p.id}>
              <ChevronRight size={12} />
              <button onClick={() => folder(p.id)}>{p.title}</button>
            </span>
          ))}
        </nav>
        <div className="home-heading">
          <div>
            {folderId && (
              <button
                className="home-back"
                onClick={() => folder(current?.parentId ?? null)}
              >
                <ArrowLeft size={13} />
                Quay lại
              </button>
            )}
            <h1>
              {query ? "Kết quả tìm kiếm" : (current?.title ?? "Dự án của bạn")}
            </h1>
            <p>
              {current
                ? "Gom các biến thể cùng nhau. Mỗi dự án con có timeline riêng."
                : "Quản lý video, chiến dịch và các biến thể của bạn."}
            </p>
          </div>
          {current && (
            <Link
              className="open-parent"
              href={"/editor/" + encodeURIComponent(current.id)}
            >
              Mở dự án này
              <ArrowUpRight size={15} />
            </Link>
          )}
        </div>
        <div className="home-list-toolbar">
          <span>
            {visible.length} dự án{folderId ? " con" : ""}
          </span>
          <label className="home-search">
            <Search size={14} />
            <input
              aria-label="Tìm dự án"
              placeholder="Tìm trong mọi dự án…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        {error && !form && (
          <div className="home-error" role="alert">
            {error}
            <button aria-label="Đóng thông báo" onClick={() => setError("")}>
              <X size={14} />
            </button>
          </div>
        )}
        {loading ? (
          <p className="home-loading">Đang tải dự án…</p>
        ) : folderId && !current ? (
          <div className="home-empty">
            <h2>Không tìm thấy dự án</h2>
            <button onClick={() => folder(null)}>Về trang chủ</button>
          </div>
        ) : (
          <div className="home-grid">
            {visible.map((p) => (
              <article className="home-card" key={p.id}>
                <Link
                  className="home-card-preview"
                  href={"/editor/" + encodeURIComponent(p.id)}
                  aria-label={"Open " + p.title}
                >
                  {p.thumbnailUrl ? (
                    <img src={p.thumbnailUrl} alt="" />
                  ) : (
                    <div className="home-card-placeholder">
                      <Film size={32} />
                      <span>{p.aspectRatio}</span>
                    </div>
                  )}
                  <span className="home-card-open">
                    Mở trình dựng
                    <ArrowUpRight size={14} />
                  </span>
                  <span className="home-ratio">
                    {p.aspectRatio}
                    {p.duration > 0 ? " · " + time(p.duration) : ""}
                  </span>
                </Link>
                <div className="home-card-info">
                  <div className="home-card-title">
                    <Link href={"/editor/" + encodeURIComponent(p.id)}>
                      {p.title}
                    </Link>
                    <details className="home-card-menu">
                      <summary aria-label={"Actions for " + p.title}>
                        <MoreHorizontal size={17} />
                      </summary>
                      <div>
                        <button
                          onClick={() => {
                            closeMenus();
                            openForm("rename", p);
                          }}
                        >
                          <Pencil size={13} />
                          Đổi tên
                        </button>
                        <button
                          onClick={() => {
                            closeMenus();
                            openForm("child", p);
                          }}
                        >
                          <GitBranch size={13} />
                          Tạo dự án con
                        </button>
                        <button disabled={busy} onClick={() => duplicate(p)}>
                          <Copy size={13} />
                          Nhân bản
                        </button>
                        <button
                          onClick={() => {
                            closeMenus();
                            openForm("move", p);
                          }}
                        >
                          <FolderInput size={13} />
                          Chuyển vào dự án
                        </button>
                        <button
                          className="danger"
                          disabled={busy}
                          onClick={() => remove(p)}
                        >
                          <Trash2 size={13} />
                          Xóa dự án
                        </button>
                      </div>
                    </details>
                  </div>
                  <p>
                    {p.clipCount} đoạn<span>·</span>
                    {p.assetCount} tư liệu<span>·</span>
                    {new Date(p.updatedAt).toLocaleDateString("vi-VN", {
                      day: "numeric",
                      month: "short",
                    })}
                  </p>
                  {query && p.parentId && (
                    <small className="search-parent">
                      Trong {projects.find((x) => x.id === p.parentId)?.title}
                    </small>
                  )}
                  <button className="child-folder" onClick={() => folder(p.id)}>
                    <GitBranch size={13} />
                    {children(p.id).length} dự án con
                    <ChevronRight size={13} />
                  </button>
                </div>
              </article>
            ))}
            <button className="home-new-card" onClick={() => openForm("new")}>
              <span>
                <Plus size={24} />
              </span>
              <strong>{folderId ? "Tạo dự án con" : "Tạo dự án"}</strong>
              <small>
                {folderId
                  ? "Một biến thể với timeline riêng"
                  : "Bắt đầu một video mới"}
              </small>
            </button>
          </div>
        )}
      </section>
      <Dialog.Root
        open={!!form}
        onOpenChange={(v) => {
          if (!v && !busy) setForm(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content className="modal project-form">
            <div className="section-heading">
              <Dialog.Title>
                {form?.mode === "rename"
                  ? "Đổi tên dự án"
                  : form?.mode === "move"
                    ? "Di chuyển dự án"
                    : form?.mode === "child" || form?.parentId
                      ? "Tạo dự án con"
                      : "Tạo dự án"}
              </Dialog.Title>
              <button
                aria-label="Đóng hộp dự án"
                disabled={busy}
                onClick={() => setForm(null)}
              >
                <X size={16} />
              </button>
            </div>
            <Dialog.Description>
              {form?.mode === "move"
                ? "Chọn dự án cha hoặc đưa về Trang chủ."
                : form?.mode === "rename"
                  ? "Đặt tên để dễ tìm và phân biệt video."
                  : form?.parentId
                    ? "Dự án này nằm trong " +
                      projects.find((p) => p.id === form.parentId)?.title +
                      "."
                    : "Tạo dự án để bắt đầu dựng video."}
            </Dialog.Description>
            <form onSubmit={submit}>
              {form?.mode === "move" ? (
                <label>
                  Đích đến
                  <select
                    aria-label="Dự án đích"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                  >
                    <option value="">Trang chủ (không có cha)</option>
                    {projects
                      .filter(
                        (p) =>
                          p.id !== form.target?.id &&
                          !ancestors(p).some((a) => a.id === form.target?.id),
                      )
                      .map((p) => (
                        <option value={p.id} key={p.id}>
                          {ancestors(p)
                            .map((a) => a.title)
                            .join(" / ")}
                        </option>
                      ))}
                  </select>
                </label>
              ) : (
                <label>
                  Tên dự án
                  <input
                    autoFocus
                    required
                    maxLength={160}
                    aria-label="Tên dự án"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ví dụ: Chiến dịch hè — Hook A"
                  />
                </label>
              )}
              {form?.mode === "child" && (
                <label className="inherit-option">
                  <input
                    type="checkbox"
                    checked={inherit}
                    onChange={(e) => setInherit(e.target.checked)}
                  />
                  Kế thừa tư liệu và timeline của dự án cha
                </label>
              )}
              {error && (
                <div role="alert" className="home-error">
                  {error}
                </div>
              )}
              <div className="project-form-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setForm(null)}
                >
                  Hủy
                </button>
                <button
                  className="primary"
                  disabled={busy || (form?.mode !== "move" && !title.trim())}
                >
                  {busy
                    ? "Đang lưu…"
                    : form?.mode === "rename"
                      ? "Lưu tên"
                      : form?.mode === "move"
                        ? "Di chuyển dự án"
                        : "Tạo dự án"}
                  <ArrowUpRight size={14} />
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
