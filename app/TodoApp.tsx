"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AppUser, List, MarkdownDoc, Task } from "@/lib/types";
import * as A from "./store";

type ClientUser = AppUser;
type ClientTask = Task;
const VIEW_KEY = "team-todo:view:v1";
type View = "today" | "starred" | string; // それ以外は listId
type Scope = "mine" | "all";

// ---------- 小さな部品 ----------
function Avatar({ u, size = 22 }: { u?: ClientUser | null; size?: number }) {
  if (!u) return null;
  const label = (u.name ?? u.email).slice(0, 1);
  return u.image ? (
    <img className="avatar" src={u.image} alt={u.name ?? u.email} width={size} height={size} referrerPolicy="no-referrer" />
  ) : (
    <span className="avatar avatar-fallback" style={{ width: size, height: size, fontSize: size * 0.5 }}>
      {label}
    </span>
  );
}

function Check({ done, onClick }: { done: boolean; onClick: () => void }) {
  return (
    <button
      className={"check" + (done ? " is-done" : "")}
      aria-label={done ? "未完了に戻す" : "完了にする"}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
        <circle cx="12" cy="12" r="9.5" />
        <path d="M7.5 12.5l3 3 6-6.5" />
      </svg>
    </button>
  );
}

function Star({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      className={"star" + (on ? " is-on" : "")}
      aria-label={on ? "スターを外す" : "スターを付ける"}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
        <path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />
      </svg>
    </button>
  );
}

// ---------- 本体 ----------
export default function TodoApp({
  me,
  ready,
  onLogout,
  onDenied,
}: {
  me: ClientUser;
  ready: boolean;
  onLogout: () => void;
  onDenied: () => void;
}) {
  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
  const { data, offline, denied } = A.useAppData(ready);
  const [view, setView] = useState<View>("today");
  const [scope, setScope] = useState<Scope>("mine");
  const [editing, setEditing] = useState<ClientTask | null>(null);
  const [adding, setAdding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [panel, setPanel] = useState<"tasks" | "markdown">("tasks");
  const [markdownEditorRequest, setMarkdownEditorRequest] = useState<"new" | string | null>(null);

  useEffect(() => {
    if (denied) onDenied();
  }, [denied, onDenied]);

  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null");
      if (v?.scope) setScope(v.scope);
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ scope }));
    } catch {}
  }, [scope]);

  // Firestore は書き込みを端末に即反映し、裏でサーバーへ送る（オフラインでも可）
  const toggle = (t: ClientTask) => A.toggleDone(t.id, !t.done);
  const star = (t: ClientTask) => A.updateTask(t.id, { starred: !t.starred }, t);
  const preserveScroll = (action: () => void) => {
    const scrolling = document.scrollingElement;
    const top = scrolling?.scrollTop ?? window.scrollY;
    const left = scrolling?.scrollLeft ?? window.scrollX;
    action();
    const restore = () => {
      window.scrollTo({ top, left, behavior: "auto" });
      if (document.scrollingElement) {
        document.scrollingElement.scrollTop = top;
        document.scrollingElement.scrollLeft = left;
      }
    };
    requestAnimationFrame(() => {
      restore();
      requestAnimationFrame(restore);
    });
  };

  const users = data?.users ?? [];
  const lists = data?.lists ?? [];
  const tasks = data?.tasks ?? [];
  const markdownDocs = data?.markdownDocs ?? [];
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const listMap = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);
  const childrenOf = useMemo(() => {
    const m = new Map<string, ClientTask[]>();
    for (const t of tasks) if (t.parentId) m.set(t.parentId, [...(m.get(t.parentId) ?? []), t]);
    return m;
  }, [tasks]);

  const topLevel = tasks.filter((t) => !t.parentId);
  const inScope = (t: ClientTask) => scope === "all" || t.assigneeId === me.id || (!t.assigneeId && t.createdById === me.id);

  // ---- 「今日」ビュー（期限ではなく、未完了タスクを表示） ----
  const todayTasks = useMemo(
    () => topLevel.filter((t) => !t.done && inScope(t)),
    [topLevel, scope, me.id],
  );
  // ---- リスト / スター ビュー ----
  const currentList: List | undefined = listMap.get(view);

  const defaultListId = currentList?.id ?? lists[0]?.id ?? "";

  // ---------- 描画 ----------
  const Row = ({ t, showList }: { t: ClientTask; showList?: boolean }) => {
    const subs = childrenOf.get(t.id) ?? [];
    const subsOpen = subs.filter((s) => !s.done);
    const assignee = t.assigneeId ? userMap.get(t.assigneeId) : null;
    return (
      <li className={"task" + (t.done ? " is-done" : "")}>
        <div className="task-main" onClick={() => setEditing(t)} role="button" tabIndex={0}>
          <Check done={t.done} onClick={() => toggle(t)} />
          <div className="task-body">
            <div className="task-title">{t.title}</div>
            {t.notes && !t.done && <div className="task-notes">{t.notes}</div>}
            <div className="task-meta">
              {showList && listMap.get(t.listId) && <span className="meta-text">{listMap.get(t.listId)!.name}</span>}
              {subs.length > 0 && (
                <span className="meta-text">
                  サブタスク {subs.length - subsOpen.length}/{subs.length}
                </span>
              )}
              {assignee && (
                <span className="assignee">
                  <Avatar u={assignee} size={18} />
                  {assignee.id === me.id ? "自分" : (assignee.name ?? assignee.email).split(" ")[0]}
                </span>
              )}
            </div>
          </div>
          {!t.done && <Star on={t.starred} onClick={() => star(t)} />}
        </div>
        {!t.done && subsOpen.length > 0 && (
          <ul className="subtasks">
            {subsOpen.map((s) => (
              <li key={s.id} className="task sub">
                <div className="task-main" onClick={() => setEditing(s)} role="button" tabIndex={0}>
                  <Check done={s.done} onClick={() => toggle(s)} />
                  <div className="task-body">
                    <div className="task-title">{s.title}</div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>チームToDo</h1>
        <div className="topbar-actions">
          <button className="icon-btn" aria-label="メニュー" onClick={() => setMenuOpen(true)}>
            <Avatar u={me} size={32} />
          </button>
        </div>
      </header>

      <nav className="top-tabs" role="tablist" aria-label="表示切り替え">
        <button
          role="tab"
          aria-selected={panel === "tasks"}
          className={panel === "tasks" ? "is-active" : ""}
          onClick={() => setPanel("tasks")}
        >
          タスク
        </button>
        <button
          role="tab"
          aria-selected={panel === "markdown"}
          className={panel === "markdown" ? "is-active" : ""}
          onClick={() => setPanel("markdown")}
        >
          Markdown
        </button>
      </nav>

      {offline && <div className="offline">オフラインです。最後に取得した内容を表示しています。</div>}

      <main className="content">
        {!data ? (
          <div className="skeleton">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="skeleton-row" />
            ))}
          </div>
        ) : panel === "markdown" ? (
          <MarkdownPanel
            key={markdownEditorRequest ?? "closed"}
            docs={markdownDocs}
            editorRequest={markdownEditorRequest}
            onEditorRequest={setMarkdownEditorRequest}
            onCreate={A.createMarkdownDoc}
            onUpdate={A.updateMarkdownDoc}
          />
        ) : (
          <>
            <div className="segmented" role="tablist">
              <button className={scope === "mine" ? "is-active" : ""} onClick={() => setScope("mine")}>
                自分の担当
              </button>
              <button className={scope === "all" ? "is-active" : ""} onClick={() => setScope("all")}>
                チーム全員
              </button>
            </div>
            {todayTasks.length === 0 ? (
              <div className="empty">
                <div className="empty-art" aria-hidden>✓</div>
                <p className="empty-title">今日やることはありません</p>
                <p className="muted">タスクを追加すると、ここに表示されます。</p>
              </div>
            ) : (
              <ul className="task-list">
                {todayTasks.map((t) => (
                  <Row key={t.id} t={t} showList />
                ))}
              </ul>
            )}
          </>
        )}
      </main>

      <button
        className="fab"
        aria-label={panel === "markdown" ? "新しいMarkdownを追加" : "タスクを追加"}
        onClick={() => panel === "markdown" ? setMarkdownEditorRequest("new") : setAdding(true)}
      >
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden>
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>

      {adding && data && (
        <TaskSheet
          mode="new"
          me={me}
          users={users}
          lists={lists}
          initial={{
            listId: defaultListId,
            assigneeId: view === "today" && scope === "mine" ? me.id : null,
          }}
          onClose={() => setAdding(false)}
          onSave={(v) => {
            preserveScroll(() => {
              setAdding(false);
              A.createTask(v);
            });
          }}
        />
      )}

      {editing && data && (
        <TaskSheet
          mode="edit"
          me={me}
          users={users}
          lists={lists}
          task={tasks.find((t) => t.id === editing.id) ?? editing}
          subtasks={childrenOf.get(editing.id) ?? []}
          initial={editing}
          onClose={() => setEditing(null)}
          onSave={(v) => {
            const before = tasks.find((t) => t.id === editing.id) ?? editing;
            preserveScroll(() => {
              setEditing(null);
              A.updateTask(before.id, v, before);
            });
          }}
          onDelete={() => {
            const id = editing.id;
            preserveScroll(() => {
              setEditing(null);
              A.deleteTask(id, tasks);
            });
          }}
          onAddSub={(title) => A.createTask({ listId: editing.listId, parentId: editing.id, title })}
          onToggleSub={toggle}
          onDeleteSub={(s) => preserveScroll(() => A.deleteTask(s.id, tasks))}
        />
      )}

      {menuOpen && (
        <Menu
          me={me}
          vapidKey={vapidKey}
          currentList={currentList}
          onLogout={onLogout}
          onClose={() => setMenuOpen(false)}
          onRename={(l) => {
            const n = prompt("リスト名を変更", l.name);
            if (n?.trim()) A.renameList(l.id, n);
          }}
          onDeleteList={(l) => {
            if (!confirm(`「${l.name}」とその中のタスクをすべて削除します。よろしいですか？`)) return;
            preserveScroll(() => {
              setView("today");
              A.deleteList(l.id).catch(console.error);
            });
          }}
          onClearDone={(l) => preserveScroll(() => A.clearCompleted(l.id, tasks))}
        />
      )}
    </div>
  );
}

function MarkdownPanel({
  docs,
  editorRequest,
  onEditorRequest,
  onCreate,
  onUpdate,
}: {
  docs: MarkdownDoc[];
  editorRequest: "new" | string | null;
  onEditorRequest: (request: "new" | string | null) => void;
  onCreate: (title: string, content: string) => string;
  onUpdate: (id: string, title: string, content: string) => void;
}) {
  const initialDocumentId = editorRequest === "new" ? null : editorRequest ?? docs[0]?.id ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(initialDocumentId);
  const [editingId, setEditingId] = useState<string | null>(initialDocumentId);
  const selected = docs.find((d) => d.id === selectedId);
  const [title, setTitle] = useState(selected?.title ?? "");
  const [content, setContent] = useState(selected?.content ?? "");
  const [editorOpen, setEditorOpen] = useState(false);

  useEffect(() => {
    if (!selectedId && docs[0]) setSelectedId(docs[0].id);
  }, [docs, selectedId]);

  useEffect(() => {
    setTitle(selected?.title ?? "");
    setContent(selected?.content ?? "");
  }, [selectedId, selected?.title, selected?.content]);

  useEffect(() => {
    if (editorRequest === "new") {
      setSelectedId(null);
      setEditingId(null);
      setTitle("");
      setContent("");
      setEditorOpen(true);
    }
    if (editorRequest && editorRequest !== "new") {
      setSelectedId(editorRequest);
      setEditingId(editorRequest);
      setEditorOpen(true);
    }
    if (editorRequest === null) setEditorOpen(false);
  }, [editorRequest]);

  const save = () => {
    if (editingId) onUpdate(editingId, title, content);
    else {
      const id = onCreate(title, content);
      setSelectedId(id);
      setEditingId(id);
    }
    setEditorOpen(false);
    onEditorRequest(null);
  };

  const download = () => {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.trim() || "document"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="markdown-panel">
      <section className="markdown-history" aria-label="これまでのMarkdown文書">
        <h2>これまでの文章</h2>
        {docs.length === 0 ? (
          <p className="muted markdown-empty">保存した文章はまだありません。右下の＋から追加できます。</p>
        ) : (
          <div className="markdown-history-list">
            {docs.map((doc) => (
              <button
                key={doc.id}
                className={"markdown-history-card" + (doc.id === selectedId ? " is-selected" : "")}
                onClick={() => onEditorRequest(doc.id)}
              >
                <strong>{doc.title || "無題の文書"}</strong>
                <span>{doc.content || "本文はありません"}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {editorOpen && (
        <div className="scrim" onClick={() => onEditorRequest(null)}>
          <div className="sheet markdown-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
            <div className="sheet-handle" />
            <div className="sheet-head">
              <button className="text-btn" onClick={() => onEditorRequest(null)}>閉じる</button>
            </div>
            <input className="markdown-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="文書タイトル" />
            <textarea
              className="markdown-editor"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="# Markdownで文章を書く\n\nここに文章を入力してください。"
              aria-label="Markdown本文"
            />
            <MarkdownPreview content={content} />
            <div className="markdown-actions">
              <button className="primary-btn" onClick={save}>保存</button>
              <button className="chip-btn" onClick={download}>.mdをダウンロード</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function renderMarkdownInline(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<]+|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).map((part, index) => {
    if (/^https?:\/\//.test(part)) {
      const trailing = part.match(/[.,!?)]$/)?.[0] ?? "";
      const href = trailing ? part.slice(0, -1) : part;
      return <span key={index}><a href={href} target="_blank" rel="noreferrer">{href}</a>{trailing}</span>;
    }
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
    return <span key={index}>{part}</span>;
  });
}

function MarkdownPreview({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let codeMode = false;
  let codeLines: string[] = [];

  const flushCode = () => {
    if (codeLines.length > 0) {
      blocks.push(<pre key={`code-${blocks.length}`}><code>{codeLines.join("\n")}</code></pre>);
      codeLines = [];
    }
  };

  const isTableSeparator = (line: string) =>
    /^\s*\\?\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\\?\|?\s*$/.test(line);
  const parseTableRow = (line: string) =>
    line.trim().replace(/^\\\|/, "|").replace(/\\\|/g, "|").replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim().startsWith("```")) {
      if (codeMode) flushCode();
      codeMode = !codeMode;
      continue;
    }
    if (codeMode) {
      codeLines.push(line);
      continue;
    }
    let separatorIndex = index + 1;
    while (separatorIndex < lines.length && !lines[separatorIndex].trim()) separatorIndex += 1;
    if (line.includes("|") && separatorIndex < lines.length && isTableSeparator(lines[separatorIndex])) {
      const header = parseTableRow(line);
      const rows: string[][] = [];
      let rowIndex = separatorIndex + 1;
      while (rowIndex < lines.length) {
        while (rowIndex < lines.length && !lines[rowIndex].trim()) rowIndex += 1;
        if (rowIndex >= lines.length || !lines[rowIndex].includes("|")) break;
        rows.push(parseTableRow(lines[rowIndex]));
        rowIndex += 1;
      }
      blocks.push(
        <div className="markdown-table-wrap" key={`table-${index}`}>
          <table>
            <thead><tr>{header.map((cell, cellIndex) => <th key={cellIndex}>{renderMarkdownInline(cell)}</th>)}</tr></thead>
            <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{header.map((_, cellIndex) => <td key={cellIndex}>{renderMarkdownInline(row[cellIndex] ?? "")}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      index = rowIndex - 1;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+\.\s+(.+)$/);
    if (heading) {
      const text = renderMarkdownInline(heading[2]);
      if (heading[1].length === 1) blocks.push(<h1 key={index}>{text}</h1>);
      else if (heading[1].length === 2) blocks.push(<h2 key={index}>{text}</h2>);
      else blocks.push(<h3 key={index}>{text}</h3>);
    } else if (bullet) {
      blocks.push(<div className="markdown-preview-list-item" key={index}>• {renderMarkdownInline(bullet[1])}</div>);
    } else if (ordered) {
      blocks.push(<div className="markdown-preview-list-item" key={index}>{ordered[0].match(/^\d+/)?.[0]}. {renderMarkdownInline(ordered[1])}</div>);
    } else if (line.startsWith("> ")) {
      blocks.push(<blockquote key={index}>{renderMarkdownInline(line.slice(2))}</blockquote>);
    } else if (line.trim()) {
      blocks.push(<p key={index}>{renderMarkdownInline(line)}</p>);
    }
  }
  if (codeMode) flushCode();

  return (
    <div className="markdown-preview" aria-label="Markdownプレビュー">
      <div className="markdown-preview-label">プレビュー</div>
      <div className="markdown-preview-body">
        {blocks.length > 0 ? blocks : <span className="muted">入力するとここに表示されます</span>}
      </div>
    </div>
  );
}

// ---------- タスク追加・編集シート ----------
function TaskSheet(props: {
  mode: "new" | "edit";
  me: ClientUser;
  users: ClientUser[];
  lists: List[];
  task?: ClientTask;
  subtasks?: ClientTask[];
  initial: Partial<ClientTask>;
  onClose: () => void;
  onSave: (v: A.TaskInput) => void;
  onDelete?: () => void;
  onAddSub?: (title: string) => void;
  onToggleSub?: (t: ClientTask) => void;
  onDeleteSub?: (t: ClientTask) => void;
}) {
  const { mode, initial, users, lists, me } = props;
  const [title, setTitle] = useState(initial.title ?? "");
  const [assigneeId, setAssigneeId] = useState<string>(initial.assigneeId ?? "");
  const [listId, setListId] = useState<string>(initial.listId ?? lists[0]?.id ?? "");
  const [subTitle, setSubTitle] = useState("");
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const isSub = !!props.task?.parentId;

  useEffect(() => {
    if (mode === "new") titleRef.current?.focus();
  }, [mode]);

  const save = () => {
    if (!title.trim()) return props.onClose();
    props.onSave({
      listId,
      title,
      assigneeId: assigneeId || null,
    });
  };

  return (
    <div className="scrim" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="sheet-handle" />
        <div className="sheet-head">
          {mode === "edit" ? (
            <button className="text-btn" onClick={props.onClose}>閉じる</button>
          ) : (
            <span />
          )}
          {mode === "edit" && props.onDelete && (
            <button
              className="text-btn danger"
              onClick={() => confirm("このタスクを削除しますか？") && props.onDelete!()}
            >
              削除
            </button>
          )}
        </div>

        {mode === "edit" && !isSub && (
          <select className="list-select" value={listId} onChange={(e) => setListId(e.target.value)}>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}

        <textarea
          ref={titleRef}
          className="title-input"
          placeholder="新しいタスク"
          value={title}
          rows={1}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              save();
            }
          }}
        />
        {!isSub && (
          <div className="field">
            <span className="field-label">担当</span>
            <div className="chips">
              <button className={"chip-btn" + (assigneeId === me.id ? " is-on" : "")} onClick={() => setAssigneeId(assigneeId === me.id ? "" : me.id)}>
                <Avatar u={me} size={18} /> 自分
              </button>
              <select className="assignee-select" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">未割り当て</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name ?? u.email}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {mode === "edit" && !isSub && (
          <div className="field field-col">
            <span className="field-label">サブタスク</span>
            <ul className="sub-edit">
              {(props.subtasks ?? []).map((s) => (
                <li key={s.id} className={s.done ? "is-done" : ""}>
                  <Check done={s.done} onClick={() => props.onToggleSub?.(s)} />
                  <span className="sub-title">{s.title}</span>
                  <button className="icon-btn small" aria-label="削除" onClick={() => props.onDeleteSub?.(s)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="sub-add"
              onSubmit={(e) => {
                e.preventDefault();
                if (subTitle.trim()) {
                  props.onAddSub?.(subTitle.trim());
                  setSubTitle("");
                }
              }}
            >
              <span className="plus">＋</span>
              <input placeholder="サブタスクを追加" value={subTitle} onChange={(e) => setSubTitle(e.target.value)} />
            </form>
          </div>
        )}

        <div className="sheet-actions">
          <button className="primary-btn" onClick={save} disabled={!title.trim()}>
            {mode === "new" ? "追加" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- メニュー（通知設定・リスト操作・ログアウト） ----------
function Menu(props: {
  me: ClientUser;
  vapidKey: string;
  currentList?: List;
  onLogout: () => void;
  onClose: () => void;
  onRename: (l: List) => void;
  onDeleteList: (l: List) => void;
  onClearDone: (l: List) => void;
}) {
  const { me, vapidKey, currentList } = props;
  const [pushState, setPushState] = useState<"unsupported" | "off" | "on" | "denied" | "loading">("loading");
  const [isStandalone, setStandalone] = useState(true);

  useEffect(() => {
    setStandalone(
      window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !vapidKey) return setPushState("unsupported");
      if (Notification.permission === "denied") return setPushState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setPushState(sub ? "on" : "off");
    })();
  }, [vapidKey]);

  const enablePush = async () => {
    setPushState("loading");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setPushState(perm === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      const r = await A.api("/api/push/subscribe", "POST", sub.toJSON());
      if (!r.ok) throw new Error("subscribe failed");
      setPushState("on");
    } catch {
      setPushState("off");
    }
  };

  const disablePush = async () => {
    setPushState("loading");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await A.api("/api/push/subscribe", "DELETE", { endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    setPushState("off");
  };

  return (
    <div className="scrim" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="sheet-handle" />
        <div className="me-row">
          <Avatar u={me} size={40} />
          <div>
            <div className="me-name">{me.name}</div>
            <div className="muted small">{me.email}</div>
          </div>
        </div>

        <div className="menu-group">
          <div className="menu-label">通知</div>
          {pushState === "unsupported" ? (
            <p className="muted small">
              {isStandalone
                ? "この端末・ブラウザはプッシュ通知に対応していません。"
                : "通知を受け取るには、先にホーム画面に追加してアプリとして開いてください（iPhoneは共有ボタン →「ホーム画面に追加」）。"}
            </p>
          ) : pushState === "denied" ? (
            <p className="muted small">通知がブロックされています。端末の設定から許可してください。</p>
          ) : (
            <button className="menu-item" disabled={pushState === "loading"} onClick={pushState === "on" ? disablePush : enablePush}>
              {pushState === "on" ? "🔔 通知オン（タップでオフ）" : "🔕 通知をオンにする"}
            </button>
          )}
          <p className="muted small">毎朝8時に「今日やること」と、タスクを割り当てられたときに通知します。</p>
        </div>

        {currentList && (
          <div className="menu-group">
            <div className="menu-label">リスト「{currentList.name}」</div>
            <button className="menu-item" onClick={() => { props.onClose(); props.onRename(currentList); }}>リスト名を変更</button>
            <button className="menu-item" onClick={() => { props.onClose(); props.onClearDone(currentList); }}>完了したタスクを削除</button>
            <button className="menu-item danger" onClick={() => { props.onClose(); props.onDeleteList(currentList); }}>リストを削除</button>
          </div>
        )}

        <div className="menu-group">
          <button className="menu-item" onClick={() => { props.onClose(); props.onLogout(); }}>ログアウト</button>
        </div>
      </div>
    </div>
  );
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}
