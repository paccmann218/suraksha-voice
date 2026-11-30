package com.rakshak.wear.health

/**
 * Spot vitals gathered at check-in start.
 * Null fields mean unavailable — they are sent as missing, never filled in.
 */
data class WatchVitals(
    val restingHr: Double? = null,
    val spo2: Int? = null,
    val steps: Long? = null,
) {
    val hasAny: Boolean
        get() = restingHr != null || spo2 != null || steps != null

    fun statusLine(): String {
        val parts = mutableListOf<String>()
        restingHr?.let { parts += "HR ${it.toInt()}" }
        spo2?.let { parts += "SpO₂ $it%" }
        steps?.let { parts += "${formatSteps(it)} steps" }
        return if (parts.isEmpty()) "Vitals unavailable" else parts.joinToString(" · ")
    }

    private fun formatSteps(n: Long): String =
        if (n >= 1000) String.format("%.1fk", n / 1000.0) else n.toString()

    companion object {
        fun sanitize(
            restingHr: Double?,
            spo2: Int?,
            steps: Long?,
        ): WatchVitals = WatchVitals(
            restingHr = restingHr?.takeIf { it.isFinite() && it in 35.0..220.0 },
            spo2 = spo2?.takeIf { it in 70..100 },
            // Tiny / zero totals are noise for a mid-day pitch — treat as missing.
            steps = steps?.takeIf { it >= 200 },
        )
    }
}
