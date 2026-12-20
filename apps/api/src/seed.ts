import { QUESTIONS, type Question } from "@quiz-pause/quiz-bank";
import { FACTORY_RULES } from "@quiz-pause/shared";
import { eq } from "drizzle-orm";

import { createDatabase, type Db } from "./db";
import { families, managedAppsBuiltin, parents, quizQuestions } from "./schema";
import { randomId } from "./util";

const DEFAULT_MANAGED_APPS = [
  { packageName: "com.example.video", displayName: "示例视频", sortOrder: 0 },
];

export interface SeedOptions {
  demo?: boolean;
}

export async function runSeed(db: Db, options: SeedOptions = {}): Promise<void> {
  const now = new Date();
  for (const app of DEFAULT_MANAGED_APPS) {
    await db
      .insert(managedAppsBuiltin)
      .values({
        id: `app_${app.packageName}`,
        packageName: app.packageName,
        displayName: app.displayName,
        enabled: true,
        sortOrder: app.sortOrder,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: managedAppsBuiltin.packageName });
  }

  const seededQuestions: readonly Question[] = QUESTIONS;
  for (const question of seededQuestions) {
    await db
      .insert(quizQuestions)
      .values({
        id: question.id,
        tier: question.tier,
        level: question.level,
        prompt: question.prompt,
        optionStyle: question.optionStyle,
        options: question.options,
        explain: question.explain,
        visual: question.visual ?? null,
        audio: question.audio ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: quizQuestions.id });
  }

  if (options.demo) {
    const existing = await db
      .select({ id: parents.id })
      .from(parents)
      .where(eq(parents.devUserId, "dev-parent-demo"))
      .limit(1);
    if (existing.length === 0) {
      const parentId = randomId("par");
      const familyId = randomId("fam");
      await db.transaction(async (tx) => {
        await tx.insert(parents).values({
          id: parentId,
          devUserId: "dev-parent-demo",
          displayName: "示例家长",
          createdAt: now,
        });
        await tx.insert(families).values({
          id: familyId,
          parentId,
          childNickname: "果果",
          ageTier: "3-5",
          membershipPlan: "free",
          membershipActive: false,
          membershipExpiresAt: null,
          membershipUpdatedAt: now,
          mode: "challenge",
          storedRules: FACTORY_RULES,
          epoch: 1,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  }
}

if (import.meta.main) {
  const database = createDatabase();
  const demo = process.argv.includes("--demo") || process.env.SEED_DEMO === "1";
  try {
    await runSeed(database.db, { demo });
    console.log(
      `seed complete: ${DEFAULT_MANAGED_APPS.length} managed apps, ${QUESTIONS.length} questions${demo ? ", demo family" : ""}`,
    );
  } finally {
    await database.end();
  }
}
