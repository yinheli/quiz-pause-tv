package com.quizpause.tv

import com.quizpause.tv.core.FACTORY_RULES
import com.quizpause.tv.core.applyVectorAction
import com.quizpause.tv.core.createState
import com.quizpause.tv.core.num
import com.quizpause.tv.core.int
import com.quizpause.tv.core.parseRuleParams
import com.quizpause.tv.core.stateView
import com.quizpause.tv.core.str
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RuleVectorTest {
    @Test
    fun replaysAllExportedRuleVectors() {
        val files = listOf("bypass.json", "challenge.json", "config.json", "gentle.json")
        var totalCases = 0
        var totalSteps = 0
        for (file in files) {
            val root = TestSupport.mapOf(TestSupport.readJson("packages/rules/vectors/$file"))
            assertEquals("vector version $file", 1.0, (root["version"] as Number).toDouble(), 0.0)
            val tolerance = (root["tolerance"] as Number).toDouble()
            val cases = TestSupport.listOf(root["cases"])
            assertTrue("$file should contain cases", cases.isNotEmpty())
            for (caseValue in cases) {
                val caseMap = TestSupport.mapOf(caseValue)
                val caseId = caseMap.str("id") ?: "?"
                val initial = TestSupport.mapOf(caseMap["initial"])
                val state = createState(
                    clockMs = initial.num("clockMs") ?: 0.0,
                    mode = initial.str("mode") ?: "challenge",
                    rules = parseRuleParams(initial["rules"], FACTORY_RULES),
                    configEpoch = initial.int("configEpoch") ?: 0,
                )
                val steps = TestSupport.listOf(caseMap["steps"])
                for ((index, stepValue) in steps.withIndex()) {
                    val step = TestSupport.mapOf(stepValue)
                    val action = TestSupport.mapOf(step["action"])
                    val result = applyVectorAction(state, action)
                    val expect = step["expect"]?.let { TestSupport.mapOf(it) }
                    try {
                        if (expect != null) {
                            TestSupport.assertJsonClose(
                                result,
                                expect["result"],
                                tolerance,
                                "$file::$caseId step[$index] result",
                            )
                            TestSupport.assertJsonClose(
                                state.stateView(),
                                expect["state"],
                                tolerance,
                                "$file::$caseId step[$index] state",
                            )
                        }
                        totalSteps += 1
                    } catch (e: AssertionError) {
                        throw AssertionError("$file::$caseId failed: ${e.message}", e)
                    }
                }
                totalCases += 1
            }
        }
        assertTrue("expected all 36 vector cases, got $totalCases", totalCases >= 36)
        assertTrue("expected at least 150 vector steps, got $totalSteps", totalSteps >= 150)
    }
}
