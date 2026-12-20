package com.quizpause.tv.core

class QuestionBank(private val questions: List<QuizQuestion>) {
    val size: Int get() = questions.size

    fun all(): List<QuizQuestion> = questions

    fun findById(id: String): QuizQuestion? = questions.firstOrNull { it.id == id }

    fun pick(tier: String, level: String, excludeIds: Collection<String>): QuizQuestion? {
        val tierQuestions = questions.filter { it.tier == tier }
        if (tierQuestions.isEmpty()) return null
        val excluded = excludeIds.toSet()
        fun choose(levelFilter: String?): QuizQuestion? {
            val pool = tierQuestions.filter { q ->
                (levelFilter == null || q.level == levelFilter) && q.id !in excluded
            }
            return if (pool.isEmpty()) null else pool.random()
        }
        return choose(level)
            ?: choose(if (level == "easy") "normal" else "easy")
            ?: choose(null)
            ?: tierQuestions.first()
    }

    companion object {
        fun parse(jsonText: String): QuestionBank {
            val list = parseJson(jsonText).asJsonArray().orEmpty().mapNotNull { item ->
                val map = item.asJsonObject() ?: return@mapNotNull null
                ModelParser.parseQuestion(map)
            }
            return QuestionBank(list)
        }
    }
}
