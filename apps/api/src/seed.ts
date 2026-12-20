import { QUESTIONS, type Question } from "@quiz-pause/quiz-bank";
import { FACTORY_RULES } from "@quiz-pause/shared";
import { createSql, type Db } from "./db";
import { randomId } from "./util";

const DEFAULT_MANAGED_APPS = [
  { packageName: "com.example.video", displayName: "示例视频", sortOrder: 0 },
];

export interface SeedOptions {
  demo?: boolean;
}

export async function runSeed(sql: Db, options: SeedOptions = {}): Promise<void> {
  const now = new Date();
  for (const app of DEFAULT_MANAGED_APPS) {
    await sql`
      INSERT INTO managed_apps_builtin
        (id, package_name, display_name, enabled, sort_order, created_at, updated_at)
      VALUES
        (${`app_${app.packageName}`}, ${app.packageName}, ${app.displayName}, true, ${app.sortOrder}, ${now}, ${now})
      ON CONFLICT (package_name) DO NOTHING
    `;
  }

  const seededQuestions: readonly Question[] = QUESTIONS;
  for (const question of seededQuestions) {
    await sql`
      INSERT INTO quiz_questions
        (id, tier, level, prompt, option_style, options, explain, visual, audio, created_at, updated_at)
      VALUES
        (
          ${question.id},
          ${question.tier},
          ${question.level},
          ${question.prompt},
          ${question.optionStyle},
          ${JSON.stringify(question.options)}::jsonb,
          ${question.explain},
          ${question.visual ? JSON.stringify(question.visual) : null}::jsonb,
          ${question.audio ? JSON.stringify(question.audio) : null}::jsonb,
          ${now},
          ${now}
        )
      ON CONFLICT (id) DO NOTHING
    `;
  }

  if (options.demo) {
    const existing = await sql<Array<{ id: string }>>`
      SELECT id FROM parents WHERE dev_user_id = 'dev-parent-demo'
    `;
    if (existing.length === 0) {
      const parentId = randomId("par");
      const familyId = randomId("fam");
      await sql.begin(async (tx) => {
        await tx`
          INSERT INTO parents (id, dev_user_id, display_name, created_at)
          VALUES (${parentId}, 'dev-parent-demo', '示例家长', ${now})
        `;
        await tx`
          INSERT INTO families
            (id, parent_id, child_nickname, age_tier, membership_plan, membership_active,
             membership_expires_at, membership_updated_at, mode, stored_rules, epoch, created_at, updated_at)
          VALUES
            (${familyId}, ${parentId}, '果果', '3-5', 'free', false, null, ${now}, 'challenge',
             ${JSON.stringify(FACTORY_RULES)}::jsonb, 1, ${now}, ${now})
        `;
      });
    }
  }
}

if (import.meta.main) {
  const sql = createSql();
  const demo = process.argv.includes("--demo") || process.env.SEED_DEMO === "1";
  try {
    await runSeed(sql, { demo });
    console.log(
      `seed complete: ${DEFAULT_MANAGED_APPS.length} managed apps, ${QUESTIONS.length} questions${demo ? ", demo family" : ""}`,
    );
  } finally {
    await sql.end();
  }
}
