"use client";

import * as React from "react";
import { Lock, MessageSquare, Pin, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import type {
  CommunityCategory,
  CommunityPostDTO,
  CommunityPostWithRepliesDTO,
} from "@/modules/community/types/community.types";

interface CommunityBoardProps {
  initialPosts: CommunityPostDTO[];
  isModerator: boolean;
}

export function CommunityBoard({
  initialPosts,
  isModerator,
}: CommunityBoardProps) {
  const [posts, setPosts] = React.useState(initialPosts);
  const [selectedPost, setSelectedPost] =
    React.useState<CommunityPostWithRepliesDTO | null>(null);
  const [category, setCategory] = React.useState<CommunityCategory>("general");
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [replyBody, setReplyBody] = React.useState("");
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/v1/community/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category, title, body }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      data?: CommunityPostDTO;
      error?: { message: string };
    };
    if (!res.ok || !payload.success || !payload.data) {
      setError(payload.error?.message ?? "Unable to create post.");
      return;
    }
    setPosts((prev) => [payload.data!, ...prev]);
    setTitle("");
    setBody("");
    setMessage("Discussion post published.");
  }

  async function handleOpenPost(postId: string) {
    setError(null);
    const res = await fetch(`/api/v1/community/posts/${postId}`);
    const payload = (await res.json()) as {
      success: boolean;
      data?: CommunityPostWithRepliesDTO;
      error?: { message: string };
    };
    if (res.ok && payload.success && payload.data) {
      setSelectedPost(payload.data);
    } else {
      setError(payload.error?.message ?? "Unable to load thread.");
    }
  }

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPost) return;
    setError(null);
    const res = await fetch(`/api/v1/community/posts/${selectedPost.id}/replies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: replyBody }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      error?: { message: string };
    };
    if (!res.ok || !payload.success) {
      setError(payload.error?.message ?? "Unable to post reply.");
      return;
    }
    setReplyBody("");
    await handleOpenPost(selectedPost.id);
  }

  async function handleModerate(
    postId: string,
    action: "hide" | "restore" | "pin" | "unpin" | "lock" | "unlock"
  ) {
    setError(null);
    const res = await fetch(`/api/v1/community/posts/${postId}/moderate`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      setMessage(`Moderation action "${action}" applied.`);
      if (selectedPost?.id === postId) {
        await handleOpenPost(postId);
      }
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Community &amp; Q&amp;A</h1>
        <p className="text-sm text-slate-600">
          Connect with peers, mentors, and instructors across India.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {message && (
        <Alert variant="success">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Start a Discussion</CardTitle>
        </CardHeader>
        <form onSubmit={handleCreatePost}>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Category</Label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as CommunityCategory)}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                >
                  <option value="general">General</option>
                  <option value="course_qa">Course Q&amp;A</option>
                  <option value="career">Career</option>
                  <option value="project_showcase">Project Showcase</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Title</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  placeholder="How to prepare for backend interviews?"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Body</Label>
              <Input
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                placeholder="Share your question or insight..."
              />
            </div>
            <Button type="submit">
              <Send className="h-4 w-4" />
              Publish Post
            </Button>
          </CardContent>
        </form>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">Recent Threads</h2>
          {posts.map((p) => (
            <Card key={p.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-1 text-base">
                    {p.isPinned && <Pin className="h-4 w-4 text-amber-600" />}
                    {p.isLocked && <Lock className="h-4 w-4 text-slate-500" />}
                    {p.title}
                  </CardTitle>
                  <Badge variant="secondary">{p.category}</Badge>
                </div>
                <CardDescription className="line-clamp-2">{p.body}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenPost(p.id)}
                >
                  <MessageSquare className="h-4 w-4" />
                  Open Thread
                </Button>
                {isModerator && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        handleModerate(p.id, p.isPinned ? "unpin" : "pin")
                      }
                    >
                      {p.isPinned ? "Unpin" : "Pin"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        handleModerate(p.id, p.isLocked ? "unlock" : "lock")
                      }
                    >
                      {p.isLocked ? "Unlock" : "Lock"}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => handleModerate(p.id, "hide")}
                    >
                      Hide
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        <div>
          {selectedPost ? (
            <Card>
              <CardHeader>
                <CardTitle>{selectedPost.title}</CardTitle>
                <CardDescription>{selectedPost.body}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  {selectedPost.replies.length === 0 ? (
                    <p className="text-xs text-slate-500">No replies yet.</p>
                  ) : (
                    selectedPost.replies.map((r) => (
                      <div key={r.id} className="rounded border bg-slate-50 p-3 text-sm">
                        <p>{r.body}</p>
                      </div>
                    ))
                  )}
                </div>
                {!selectedPost.isLocked ? (
                  <form onSubmit={handleReply} className="flex gap-2">
                    <Input
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      required
                      placeholder="Write a reply..."
                    />
                    <Button type="submit" size="sm">
                      Reply
                    </Button>
                  </form>
                ) : (
                  <p className="text-xs text-amber-700">
                    This thread is locked by a moderator.
                  </p>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="py-12 text-center text-sm text-slate-500">
                Select a thread to view replies.
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
