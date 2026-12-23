import { notFound, redirect } from "next/navigation";
import { pageForAddress } from "@/lib/repoAddress";

/** github.com/owner/repo with the site name replaced opens the same thing here. */
export default async function RepositoryAddress({ params }: { params: Promise<{ owner: string; repo: string; rest?: string[] }> }) {
  const { owner, repo, rest = [] } = await params;
  const page = pageForAddress(decodeURIComponent(owner), decodeURIComponent(repo), rest.map(decodeURIComponent));
  if (!page) notFound();
  redirect(page);
}
