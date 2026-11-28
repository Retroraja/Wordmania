package com.retroraja.wordnoid.data

import android.content.Context
import android.os.SystemClock
import android.util.Log
import com.retroraja.wordnoid.core.Dictionary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Loads the everyday word list once and keeps it in memory. */
object Words {
    @Volatile private var dict: Dictionary? = null

    suspend fun load(context: Context): Dictionary {
        dict?.let { return it }
        return withContext(Dispatchers.IO) {
            dict ?: run {
                val start = SystemClock.elapsedRealtime()
                val bytes = context.applicationContext.assets.open("play_words.txt").use { it.readBytes() }
                // 1.5: MATCH accepts every English word (rude words removed). Hints and levels keep the everyday list.
                runCatching {
                    val all = context.applicationContext.assets.open("match_words.txt").use { it.readBytes() }
                    com.retroraja.wordnoid.core.MatchWords.dict = Dictionary.fromSortedBytes(all)
                }
                Dictionary.fromSortedBytes(bytes).also {
                    dict = it
                    Log.i("Wordnoid", "Loaded ${it.size} words in ${SystemClock.elapsedRealtime() - start} ms")
                }
            }
        }
    }
}
