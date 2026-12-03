export type CommunityCategory =
  | "general"
  | "course_qa"
  | "career"
  | "project_showcase"
  | "announcement";

export type CommunityItemStatus = "active" | "hidden" | "deleted";

export interface CommunityPostDTO {
  id: string;
  authorId: string;
  courseId: string | null;
  category: CommunityCategory;
  title: string;
  body: string;
  isPinned: boolean;
  isLocked: boolean;
  status: CommunityItemStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityReplyDTO {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  isAcceptedAnswer: boolean;
  status: CommunityItemStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPostWithRepliesDTO extends CommunityPostDTO {
  replies: CommunityReplyDTO[];
}
