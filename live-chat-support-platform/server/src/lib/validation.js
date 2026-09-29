const { z } = require('zod');

// Session contract mirrors client-generated identity payload.
const sessionSchema = z.object({
  userId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  role: z.enum(['agent', 'customer'])
});

const createRoomSchema = z.object({
  name: z.string().trim().min(2).max(100),
  createdBy: z.string().uuid().optional()
});

const searchSchema = z.object({
  q: z.string().trim().min(1).max(120),
  roomId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

const listMessagesSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  before: z.string().optional()
});

const joinRoomSchema = sessionSchema.extend({ roomId: z.string().uuid() });
const attachmentSchema = z.object({
  url: z.string().regex(/^\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/),
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(150),
  size: z.number().int().min(0).max(10 * 1024 * 1024)
});
const sendMessageSchema = joinRoomSchema.extend({
  content: z.string().trim().max(8000).default(''),
  attachment: attachmentSchema.nullable().optional()
}).refine(value => value.content || value.attachment, { message: 'Message content or attachment required' });
const typingSchema = z.object({ roomId: z.string().uuid(), userId: z.string().uuid(), isTyping: z.boolean() });
const markReadSchema = z.object({ roomId: z.string().uuid(), userId: z.string().uuid(), uptoMessageId: z.string().uuid() });
const watchAgentSchema = sessionSchema.pick({ userId: true, name: true });

function validateOrRespond(schema, value, res) {
  // Use one helper to keep every endpoint's validation error shape predictable.
  const parsed = schema.safeParse(value);

  if (!parsed.success) {
    res.status(400).json({
      message: 'Validation failed',
      errors: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message
      }))
    });

    return null;
  }

  return parsed.data;
}

module.exports = {
  joinRoomSchema,
  sendMessageSchema,
  typingSchema,
  markReadSchema,
  watchAgentSchema,
  sessionSchema,
  createRoomSchema,
  searchSchema,
  listMessagesSchema,
  validateOrRespond
};
