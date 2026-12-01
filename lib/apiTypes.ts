// API 응답 형태. 서버 서비스가 만들고 화면이 그대로 쓴다. docs/design.md 9절.
import type { GroupStatus } from "./rules";

export type Role = "HOST" | "MEMBER";

export type GroupSummary = {
  code: string;
  name: string;
  status: GroupStatus;
  role: Role;
  bookTitle: string;
  bookAuthor: string | null;
  hasCover: boolean;
  memberCount: number;
  myPercentage: number;
};

export type MemberView = {
  membershipId: string;
  nickname: string;
  color: string;
  role: Role;
  percentage: number;
  isMe: boolean;
};

export type GroupState = {
  code: string;
  name: string;
  status: GroupStatus;
  version: number;
  capacity: number;
  book: { title: string; author: string | null; hasCover: boolean; spineCount: number };
  members: MemberView[];
  me: {
    membershipId: string;
    role: Role;
    nickname: string;
    color: string;
    furthestCfi: string | null;
    percentage: number;
  };
};

export type JoinPreview = {
  code: string;
  name: string;
  status: GroupStatus;
  bookTitle: string;
  bookAuthor: string | null;
  memberCount: number;
  capacity: number;
  takenColors: string[];
  isMember: boolean;
};

export type HighlightAuthor = {
  membershipId: string;
  nickname: string;
  color: string;
  noteFont: string;
  isMe: boolean;
};

// author가 null이면 모임을 나간 사람의 밑줄이다. 작성자를 추정할 수 있는 키(멤버십 id, 색, 글씨체)는 넣지 않는다.
export type HighlightView = {
  id: string;
  cfiRange: string;
  chapterHref: string | null;
  selectedText: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  author: HighlightAuthor | null;
};

export type ProgressResult = { advanced: boolean; furthestCfi: string | null; percentage: number };

export type ApiErrorBody = { error: { code: string; message: string } };
