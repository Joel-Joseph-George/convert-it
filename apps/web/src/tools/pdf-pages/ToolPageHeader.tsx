import * as React from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { EngineBadge } from "@/components/shared/EngineBadge";
import { PrivacyLine } from "@/components/shared/PrivacyLine";
import { FavoriteButton } from "@/components/tool/FavoriteButton";
import type { Category } from "@/features/registry/types";

/** Breadcrumb, title and privacy line shared by the custom tool pages. */
export function ToolPageHeader({
  toolId,
  title,
  description,
  category = "pdf",
  categoryLabel = "PDF",
}: {
  /** Registry id, for the favorite star. */
  toolId: string;
  title: string;
  description: string;
  /** Category the breadcrumb links back to. */
  category?: Category;
  categoryLabel?: string;
}): React.ReactElement {
  return (
    <>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link
          to="/tools"
          search={{ q: "", category }}
          className="flex items-center gap-1 transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Tools</span>
        </Link>
        <span>/</span>
        <span className="font-medium text-foreground">{categoryLabel}</span>
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {title}
          </h1>
          <div className="flex items-center gap-1">
            <FavoriteButton toolId={toolId} toolName={title} />
            <EngineBadge engine="browser" />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{description}</p>
        <PrivacyLine engine="browser" />
      </div>
    </>
  );
}

export function ErrorBanner({
  message,
}: {
  message: string;
}): React.ReactElement {
  return (
    <div
      role="alert"
      className="rounded-card border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
    >
      {message}
    </div>
  );
}
