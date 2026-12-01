"use client";

import { useEffect, useState } from "react";
import ColorPicker from "./ColorPicker";
import ConfirmDialog from "./ConfirmDialog";
import { api, errorMessage } from "@/lib/api";
import type { GroupState } from "@/lib/apiTypes";
import { STATUS_LABEL } from "@/lib/rules";

type Dialog = "start" | "finish" | "leave" | "delete" | null;

const DIALOGS = {
  start: {
    title: "읽기를 시작할까요?",
    message: "시작하면 모두 밑줄과 메모를 남길 수 있어요. 시작한 모임은 지울 수 없고 완독 처리로만 마무리할 수 있어요.",
    confirm: "읽기 시작",
  },
  finish: {
    title: "완독 처리할까요?",
    message: "완독하면 되돌릴 수 없어요. 그 뒤로는 새 메모, 메모 고치기·지우기, 참가, 나가기가 모두 막혀요.",
    confirm: "완독 처리",
  },
  delete: {
    title: "모임을 지울까요?",
    message: "모임과 올린 책 파일이 모두 지워지고 되돌릴 수 없어요.",
    confirm: "지우기",
  },
} as const;

export default function GroupPanel({
  group,
  myHighlightCount,
  onChanged,
}: {
  group: GroupState;
  myHighlightCount: number;
  onChanged: () => Promise<void> | void;
}) {
  const isHost = group.me.role === "HOST";
  const finished = group.status === "FINISHED";
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteUrl, setInviteUrl] = useState(`/join/${group.code}`);

  const [nickname, setNickname] = useState(group.me.nickname);
  const [color, setColor] = useState(group.me.color);
  const [meError, setMeError] = useState<string | null>(null);
  const [meSaved, setMeSaved] = useState(false);

  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(group.name);
  const [renameError, setRenameError] = useState<string | null>(null);

  async function rename() {
    setRenameError(null);
    try {
      await api(`/api/groups/${group.code}`, { method: "PATCH", json: { name: newName, version: group.version } });
      setRenaming(false);
      await onChanged();
    } catch (err) {
      setRenameError(errorMessage(err));
    }
  }

  useEffect(() => setInviteUrl(`${window.location.origin}/join/${group.code}`), [group.code]);
  useEffect(() => {
    setNickname(group.me.nickname);
    setColor(group.me.color);
  }, [group.me.nickname, group.me.color]);

  const taken = group.members.filter((m) => !m.isMe).map((m) => m.color);
  const meDirty = nickname.trim() !== group.me.nickname || color !== group.me.color;

  async function run(action: Exclude<Dialog, null>) {
    setBusy(true);
    setDialogError(null);
    try {
      if (action === "start" || action === "finish") {
        await api(`/api/groups/${group.code}/status`, {
          method: "POST",
          json: { to: action === "start" ? "READING" : "FINISHED", version: group.version },
        });
        setDialog(null);
        await onChanged();
      } else if (action === "leave") {
        await api(`/api/groups/${group.code}/members/me`, { method: "DELETE" });
        window.location.assign("/library");
        return;
      } else {
        await api(`/api/groups/${group.code}`, { method: "DELETE" });
        window.location.assign("/library");
        return;
      }
    } catch (err) {
      setDialogError(errorMessage(err));
    }
    setBusy(false);
  }

  async function saveMe() {
    setMeError(null);
    setMeSaved(false);
    try {
      await api(`/api/groups/${group.code}/members/me`, { method: "PATCH", json: { nickname, color } });
      setMeSaved(true);
      await onChanged();
    } catch (err) {
      setMeError(errorMessage(err));
      await onChanged();
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  const leaveMessage = `나가면 내 밑줄과 메모 ${myHighlightCount}개는 이름 없이 회색으로 남고, 다시 수정하거나 지울 수 없어요. 지우고 싶은 메모는 나가기 전에 지워 주세요.`;

  return (
    <div className="space-y-8 p-4" data-testid="group-panel">
      <section className="space-y-3">
        <h2 className="truncate text-lg font-medium text-ink">{group.name}</h2>
        <p className="text-[15px] text-ink">
          {STATUS_LABEL[group.status]}
          {isHost ? " · 내가 방장" : ""}
        </p>
        <p className="text-[15px] text-ink/80">
          {group.book.title}
          {group.book.author ? ` · ${group.book.author}` : ""}
        </p>
        {isHost && !finished && !renaming && (
          <button
            type="button"
            onClick={() => {
              setNewName(group.name);
              setRenaming(true);
            }}
            className="h-11 rounded-xl px-0 text-[15px] text-ink underline underline-offset-4"
          >
            모임 이름 바꾸기
          </button>
        )}
        {renaming && (
          <div className="space-y-2">
            <label htmlFor="group-rename" className="block text-[15px] text-ink/80">
              새 모임 이름
            </label>
            <input
              id="group-rename"
              value={newName}
              maxLength={40}
              onChange={(e) => setNewName(e.target.value)}
              className="h-11 w-full rounded-xl border border-ink/20 bg-white px-3 text-base text-ink focus:border-ink/50 focus:outline-none"
            />
            {renameError && (
              <p role="alert" className="text-[15px] text-danger">
                {renameError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenaming(false)} className="h-11 rounded-xl px-4 text-base text-ink/80 hover:bg-ink/5">
                취소
              </button>
              <button type="button" onClick={rename} className="h-11 rounded-xl bg-ink px-4 text-base font-medium text-paper">
                저장
              </button>
            </div>
          </div>
        )}
        {isHost && group.status === "RECRUITING" && (
          <button type="button" onClick={() => setDialog("start")} className="h-11 w-full rounded-xl bg-ink text-base font-medium text-paper">
            읽기 시작
          </button>
        )}
        {isHost && group.status === "READING" && (
          <button type="button" onClick={() => setDialog("finish")} className="h-11 w-full rounded-xl bg-ink text-base font-medium text-paper">
            완독 처리
          </button>
        )}
        {group.status === "RECRUITING" && !isHost && <p className="text-[15px] text-ink/80">방장이 읽기를 시작하면 메모를 남길 수 있어요.</p>}
        {finished && <p className="text-[15px] text-ink/80">완독한 모임이에요. 메모는 읽기만 할 수 있어요.</p>}
      </section>

      {!finished && (
        <section className="space-y-2">
          <h3 className="text-base font-medium text-ink">초대</h3>
          <p className="text-[15px] text-ink/80">
            코드 <span className="font-semibold tracking-[0.15em] text-ink" data-testid="invite-code">{group.code}</span>
          </p>
          <button type="button" onClick={copyInvite} className="h-11 w-full rounded-xl border border-ink/20 text-base text-ink">
            {copied ? "초대 링크를 복사했어요" : "초대 링크 복사"}
          </button>
        </section>
      )}

      <section className="space-y-3">
        <h3 className="text-base font-medium text-ink">
          같이 읽는 사람 {group.members.length}/{group.capacity}
        </h3>
        <ul className="space-y-3">
          {group.members.map((m) => {
            const pct = Math.round(m.percentage * 100);
            return (
              <li key={m.membershipId} className="space-y-1">
                <div className="flex items-center justify-between text-[15px]">
                  <span className="flex min-w-0 items-center gap-2 text-ink">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: m.color }} />
                    <span className="truncate">{m.nickname}</span>
                    {m.role === "HOST" && <span className="text-ink/70">방장</span>}
                    {m.isMe && <span className="text-ink/70">(나)</span>}
                  </span>
                  <span className="text-ink/80">{pct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/10">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: m.color }} />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {!finished && (
        <section className="space-y-3">
          <h3 className="text-base font-medium text-ink">이 모임에서의 나</h3>
          <label htmlFor="my-nickname" className="block text-[15px] text-ink/80">
            닉네임
          </label>
          <input
            id="my-nickname"
            value={nickname}
            maxLength={12}
            onChange={(e) => {
              setNickname(e.target.value);
              setMeSaved(false);
            }}
            className="h-11 w-full rounded-xl border border-ink/20 bg-white px-3 text-base text-ink focus:border-ink/50 focus:outline-none"
          />
          <ColorPicker
            value={color}
            taken={taken}
            onChange={(c) => {
              setColor(c);
              setMeSaved(false);
            }}
          />
          {meError && (
            <p role="alert" className="text-[15px] text-danger">
              {meError}
            </p>
          )}
          <button
            type="button"
            disabled={!meDirty}
            onClick={saveMe}
            className="h-11 w-full rounded-xl border border-ink/20 text-base text-ink disabled:opacity-50"
          >
            {meSaved && !meDirty ? "저장했어요" : "저장"}
          </button>
        </section>
      )}

      {!finished && (
        <section className="border-t border-ink/10 pt-4">
          {isHost ? (
            <button type="button" onClick={() => setDialog("delete")} className="h-11 w-full rounded-xl text-base text-danger hover:bg-danger/5">
              모임 지우기
            </button>
          ) : (
            <button type="button" onClick={() => setDialog("leave")} className="h-11 w-full rounded-xl text-base text-danger hover:bg-danger/5">
              모임 나가기
            </button>
          )}
        </section>
      )}

      {dialog && (
        <ConfirmDialog
          title={dialog === "leave" ? "모임을 나갈까요?" : DIALOGS[dialog].title}
          message={dialog === "leave" ? leaveMessage : DIALOGS[dialog].message}
          confirmLabel={dialog === "leave" ? "나가기" : DIALOGS[dialog].confirm}
          danger={dialog === "leave" || dialog === "delete"}
          busy={busy}
          error={dialogError}
          onConfirm={() => run(dialog)}
          onCancel={() => {
            setDialog(null);
            setDialogError(null);
          }}
        />
      )}
    </div>
  );
}
