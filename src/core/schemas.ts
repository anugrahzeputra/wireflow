import { z } from 'zod';

export const BrandColorsSchema = z.object({
  bg: z.string().min(1),
  surface: z.string().min(1),
  text: z.string().min(1),
  primary: z.string().min(1),
  border: z.string().min(1),
}).catchall(z.string().min(1));

export const BrandTypographySchema = z.object({
  fontFamily: z.string().min(1),
  scale: z.record(z.string().min(1), z.string().min(1)),
});

export const BrandSchema = z.object({
  name: z.string().min(1),
  colors: BrandColorsSchema,
  typography: BrandTypographySchema,
  radius: z.record(z.string().min(1), z.string().min(1)),
  notes: z.string().optional(),
});

export type Brand = z.infer<typeof BrandSchema>;

export const CommentStatusSchema = z.enum(['open', 'resolved']);
export type CommentStatus = z.infer<typeof CommentStatusSchema>;

export const CommentSchema = z.object({
  id: z.string().min(1),
  screen: z.string().min(1),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  selector: z.string().min(1).optional(),
  body: z.string().min(1),
  status: CommentStatusSchema,
  createdAt: z.string().datetime(),
  resolvedAt: z.string().datetime().nullable(),
  resolutionNote: z.string().nullable(),
});

export type WireframeComment = z.infer<typeof CommentSchema>;

export const CommentsFileSchema = z.object({
  version: z.literal(1),
  comments: z.array(CommentSchema),
});

export type CommentsFile = z.infer<typeof CommentsFileSchema>;

export const FlowScreenSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

export type FlowScreen = z.infer<typeof FlowScreenSchema>;

export const FlowEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
});

export type FlowEdge = z.infer<typeof FlowEdgeSchema>;

export const FlowsFileSchema = z.object({
  version: z.literal(1),
  screens: z.array(FlowScreenSchema),
  edges: z.array(FlowEdgeSchema),
});

export type FlowsFile = z.infer<typeof FlowsFileSchema>;

export const RegistryProjectSchema = z.object({
  name: z.string().min(1),
  path: z.string().min(1),
  lastOpened: z.string().datetime(),
});

export type RegistryProject = z.infer<typeof RegistryProjectSchema>;

export const RegistryFileSchema = z.object({
  version: z.literal(1),
  projects: z.array(RegistryProjectSchema),
});

export type RegistryFile = z.infer<typeof RegistryFileSchema>;

export const GlobalConfigSchema = z.object({
  defaultPort: z.number().int().min(1024).max(65535).default(4321),
});

export type GlobalConfig = z.infer<typeof GlobalConfigSchema>;

/**
 * Validates unknown data against a Zod schema and throws a concise,
 * file-contextualized error if validation fails.
 */
export function parseWithContext<T>(
  schema: z.ZodType<T>,
  data: unknown,
  fileLabel: string,
): T {
  const result = schema.safeParse(data);
  if (result.success) {
    return result.data;
  }

  const issues = result.error.issues
    .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid ${fileLabel}: ${issues}`);
}
