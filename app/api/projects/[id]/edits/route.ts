import { and, eq } from 'drizzle-orm'
import { getServerSession } from 'next-auth'
import { NextResponse } from 'next/server'
import { authOptions } from '@/lib/auth'
import { db } from '@/lib/db'
import { projectData, videoProjects } from '@/lib/schema'
import { createNewVersion } from '@/lib/versionMapper'
import { prepareWorkflowEdit, type WorkflowEdit } from '@/lib/workflow-edit'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => null)
  if (!body || typeof body.versionId !== 'string' || !body.versionId ||
      typeof body.versionGroupId !== 'string' || !body.versionGroupId ||
      !['character', 'storyboard', 'scene_video'].includes(body.kind) ||
      !['string', 'number'].includes(typeof body.itemId) ||
      (body.frame != null && (body.kind !== 'storyboard' || !['first', 'last'].includes(body.frame))) ||
      (body.prompt != null && (typeof body.prompt !== 'string' || !body.prompt.trim())) ||
      (body.imageUrl != null && (body.kind === 'scene_video' || typeof body.imageUrl !== 'string' ||
        !body.imageUrl.trim() || /^(blob:|data:)/i.test(body.imageUrl)))) {
    return NextResponse.json({ error: 'Invalid workflow edit' }, { status: 400 })
  }

  const [record] = await db.select({ source: projectData }).from(projectData)
    .innerJoin(videoProjects, eq(videoProjects.id, projectData.projectId))
    .where(and(eq(videoProjects.userId, session.user.id), eq(projectData.projectId, id), eq(projectData.id, body.versionId)))
  if (!record) return NextResponse.json({ error: 'Version not found' }, { status: 404 })

  const edit = body as WorkflowEdit
  const prepared = prepareWorkflowEdit(record.source, edit)
  if (!prepared) return NextResponse.json({ error: 'Asset not found' }, { status: 404 })
  const { affectedScenes, ...assets } = prepared
  const keepFinal = affectedScenes.length === 0
  const overrides = keepFinal ? {
    ...assets, finalVideoUrl: record.source.finalVideoUrl, finalVideoThumbnail: record.source.finalVideoThumbnail,
    finalVideoDuration: record.source.finalVideoDuration, finalVideoSize: record.source.finalVideoSize,
  } : assets
  const { newVersionId, newVersionNumber } = await createNewVersion(id, body.versionId, body.versionGroupId, 'scene_video', overrides)
  return NextResponse.json({ versionId: newVersionId, version: newVersionNumber, affectedScenes })
}
