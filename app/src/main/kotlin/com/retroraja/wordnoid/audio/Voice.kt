package com.retroraja.wordnoid.audio

import android.content.Context
import android.speech.tts.TextToSpeech
import java.util.Locale

/**
 * Short cheerful voice lines ("Wordnoooid!", "Awesome!") with the phone's own text-to-speech,
 * so there are no voice files. A high, bouncy voice. Silent if the phone has no speech engine.
 */
class Voice(context: Context) {
    private var ready = false
    /** "Wordnoid!" saved once as a sound file, so it plays instantly (the speech engine can take seconds to start). */
    private val nameFile = java.io.File(context.applicationContext.cacheDir, "wordnoid_name_v1.wav")
    private var player: android.media.MediaPlayer? = null
    var enabled = true
    private val tts: TextToSpeech = TextToSpeech(context.applicationContext) { status ->
        if (status == TextToSpeech.SUCCESS) {
            runCatching {
                tts.language = Locale.US
                tts.setPitch(1.45f)
                tts.setSpeechRate(0.95f)
                ready = true
                if (!nameFile.exists() || nameFile.length() < 2000) {
                    val tmp = java.io.File(nameFile.path + ".tmp")
                    tts.setOnUtteranceProgressListener(object : android.speech.tts.UtteranceProgressListener() {
                        override fun onStart(id: String?) {}
                        override fun onDone(id: String?) { if (id == "name-file") runCatching { tmp.renameTo(nameFile) } }
                        @Deprecated("old api") override fun onError(id: String?) {}
                    })
                    tts.synthesizeToFile(WORDNOID, null, tmp, "name-file")
                }
            }
        }
    }

    fun say(text: String) {
        if (!enabled || !ready) return
        runCatching { tts.setPitch(1.45f); tts.setSpeechRate(0.95f); tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, text) }
    }

    /** Guide voice (daily features): normal pitch, a bit slower, so every word is clear. */
    fun sayCalm(text: String) {
        if (!enabled || !ready) return
        runCatching { tts.setPitch(1.0f); tts.setSpeechRate(0.9f); tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, text) }
    }

    /** Says the game's name from the saved file. With [onlyIfInstant], says nothing when the file isn't ready yet (never late). */
    fun sayName(onlyIfInstant: Boolean = false) {
        if (!enabled) return
        if (nameFile.exists() && nameFile.length() >= 2000) {
            runCatching {
                player?.release()
                player = android.media.MediaPlayer().apply {
                    setDataSource(nameFile.path)
                    setOnCompletionListener { it.release(); if (player === it) player = null }
                    prepare(); start()
                }
            }
        } else if (!onlyIfInstant) say(WORDNOID)
    }

    fun stop() { runCatching { tts.stop() } }

    fun release() { runCatching { tts.stop(); tts.shutdown() }; runCatching { player?.release() }; player = null }

    companion object {
        /** The game's name, said long and happy. */
        const val WORDNOID = "Word, nooooid!"
    }
}
