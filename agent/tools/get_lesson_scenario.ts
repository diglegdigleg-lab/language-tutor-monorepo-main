import { getLessonGuide } from "@language-tutor/contracts";
import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Load the authored scenario, goals, phrases, and language note for a ParleLive lesson before tutoring it.",
  inputSchema: z.object({
    lessonKey: z.string().regex(/^(fr|de|es)\.[a-z0-9-]+$/),
  }),
  async execute({ lessonKey }) {
    const guide = getLessonGuide(lessonKey);
    if (!guide) {
      return {
        found: false,
        lessonKey,
        message: "That lesson key is not in the ParleLive curriculum.",
      };
    }

    return {
      found: true,
      lessonKey: guide.lessonKey,
      language: guide.trackSlug,
      moduleNumber: guide.moduleNumber,
      level: guide.levelLabel,
      setting: guide.setting,
      roleplayBrief: guide.roleplayBrief,
      twistPrompt: guide.twistPrompt,
      practiceSteps: guide.practiceSteps,
      keyPhrases: guide.keyPhrases,
      languageNote: guide.languageNote,
      sampleDialogue: guide.sampleDialogue,
    };
  },
});
