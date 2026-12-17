import { z } from "zod";

export const EtsyImagePromptsSchema = z.object({
  prompts: z.array(z.string().trim().min(12).max(1000)).refine(
    (prompts) => prompts.length === 5 || prompts.length === 10,
    { message: "5 veya 10 görsel promptu gerekli" },
  ).refine(
    (prompts) => new Set(prompts.map((prompt) => prompt.toLocaleLowerCase("tr-TR"))).size === prompts.length,
    { message: "Görsel promptları birbirinden farklı olmalı" },
  ),
});
