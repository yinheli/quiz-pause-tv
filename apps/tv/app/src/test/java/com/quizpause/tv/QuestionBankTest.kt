package com.quizpause.tv

import com.quizpause.tv.core.QuestionBank
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QuestionBankTest {
    @Test
    fun bundledBankHas25ValidQuestionsMatchingSchema() {
        val file = File(TestSupport.repoRoot(), "apps/tv/app/src/main/assets/questions.json")
        val bank = QuestionBank.parse(file.readText(Charsets.UTF_8))
        assertEquals(25, bank.size)
        val counts = bank.all().groupingBy { it.tier }.eachCount()
        assertEquals(9, counts["3-5"])
        assertEquals(8, counts["6-8"])
        assertEquals(8, counts["9-10"])
        val ids = HashSet<String>()
        val icons = HashSet<String>()
        for (q in bank.all()) {
            assertTrue("id ${q.id}", Regex("^[a-z0-9][a-z0-9-]*$").matches(q.id))
            assertTrue("duplicate ${q.id}", ids.add(q.id))
            assertTrue("prompt ${q.id}", q.prompt.isNotBlank())
            assertTrue("explain ${q.id}", q.explain.isNotBlank())
            assertTrue("level ${q.id}", q.level == "normal" || q.level == "easy")
            val range = when (q.tier) {
                "3-5" -> 2..3
                "6-8" -> 3..3
                "9-10" -> 3..4
                else -> error("unknown tier ${q.tier}")
            }
            assertTrue("options count ${q.id}", q.options.size in range)
            assertEquals("one correct ${q.id}", 1, q.options.count { it.correct == true })
            for (opt in q.options) {
                assertTrue("option label ${q.id}", opt.label.isNotBlank())
                if (q.optionStyle == "icons") assertNotNull("icon required ${q.id}", opt.icon)
                opt.icon?.let { icons.add(it) }
            }
            q.visual?.let { visual ->
                icons.add(visual.icon)
                if (visual.type == "items") {
                    val count = visual.count ?: 0
                    assertTrue("visual count ${q.id}", count in 1..10)
                }
                if (visual.type == "groups") {
                    val groups = visual.groups ?: emptyList()
                    assertTrue("visual groups ${q.id}", groups.isNotEmpty() && groups.sum() <= 10)
                }
            }
        }
        for (tier in listOf("3-5", "6-8", "9-10")) {
            val levels = bank.all().filter { it.tier == tier }.map { it.level }.toSet()
            assertTrue("$tier normal", "normal" in levels)
            assertTrue("$tier easy", "easy" in levels)
        }
        val expectedIcons = setOf(
            "circleRed", "circleBlue", "squareYellow", "triangleGreen", "starYellow",
            "sun", "moon", "apple", "carrot", "balloon", "fish", "bird", "elephant",
        )
        assertTrue(icons.containsAll(expectedIcons))
        val iconDir = File(TestSupport.repoRoot(), "apps/tv/app/src/main/res/drawable")
        val resourceNames = iconDir.listFiles()?.map { it.name }?.toSet() ?: emptySet()
        assertEquals(13, expectedIcons.size)
        for (key in expectedIcons) {
            val snake = key.replace(Regex("(?<!^)(?=[A-Z])"), "_").lowercase()
            assertTrue("missing drawable for $key -> q_icon_$snake.xml", "q_icon_$snake.xml" in resourceNames)
        }
    }

    @Test
    fun picksRequestedLevelAndAvoidsRecentIds() {
        val file = File(TestSupport.repoRoot(), "apps/tv/app/src/main/assets/questions.json")
        val bank = QuestionBank.parse(file.readText(Charsets.UTF_8))
        val recent = bank.all().filter { it.tier == "6-8" && it.level == "normal" }.map { it.id }
        val pickedEasy = bank.pick("6-8", "normal", recent)
        assertNotNull(pickedEasy)
        assertTrue(pickedEasy!!.id !in recent)
        val easy = bank.pick("6-8", "easy", emptyList())
        assertEquals("easy", easy?.level)
    }
}
