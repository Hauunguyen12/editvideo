import Studio from "@/components/studio";
import { getProject } from "@/server/db";
import { notFound } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function EditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!getProject(id)) notFound();
  return <Studio projectId={id} />;
}
