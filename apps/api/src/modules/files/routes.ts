import { idParamSchema, isStaffRole, MAX_UPLOAD_BYTES, type Role } from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireAuth } from '../../auth/guard';
import { parseOrThrow } from '../../errors';
import { actor, badRequest } from '../../http';
import type { FileReader, FilesService } from './service';

export function fileReader(request: FastifyRequest): FileReader {
  const me = actor(request);
  return { userId: me.id, role: me.role, isStaff: isStaffRole(me.role as Role) };
}

/** Pictures and PDFs open in the browser; anything else downloads. */
const INLINE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

export function registerFilesRoutes(app: FastifyInstance, files: FilesService) {
  app.post('/files', { preHandler: requireAuth }, async (request, reply) => {
    if (!request.isMultipart()) badRequest('Send the file as multipart/form-data.');
    const part = await request.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
    if (!part) badRequest('No file was sent.');
    const data = await part.toBuffer().catch(() => badRequest('Files can be up to 10 MB.'));
    if (part.file.truncated) badRequest('Files can be up to 10 MB.');
    const ref = await files.upload(actor(request).id, {
      name: part.filename,
      mime: part.mimetype,
      data,
    });
    reply.code(201);
    return ref;
  });

  app.get('/files/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { file, stream } = await files.open(id, fileReader(request));
    const disposition = INLINE.has(file.mime) ? 'inline' : 'attachment';
    reply
      .header('content-type', file.mime)
      .header('content-length', String(file.size))
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', 'private, max-age=3600')
      .header(
        'content-disposition',
        `${disposition}; filename="${file.name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      );
    return reply.send(stream);
  });

  app.delete('/files/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await files.remove(id, actor(request).id);
    reply.code(204);
  });
}
