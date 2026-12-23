package com.retroraja.wordnoid.ui

import android.Manifest
import android.app.Activity
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.TextStyle
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.retroraja.wordnoid.ads.Ads
import com.retroraja.wordnoid.audio.Music
import com.retroraja.wordnoid.audio.SoundFx
import com.retroraja.wordnoid.audio.Voice
import com.retroraja.wordnoid.core.Booster
import com.retroraja.wordnoid.core.Dictionary
import com.retroraja.wordnoid.core.Levels
import com.retroraja.wordnoid.data.Daily
import com.retroraja.wordnoid.data.Progress
import com.retroraja.wordnoid.data.Reminders
import com.retroraja.wordnoid.data.Words

private sealed interface Screen {
    data object Intro : Screen
    data object FirstTime : Screen
    data object Town : Screen
    data object Map : Screen
    data class World(val world: Int) : Screen
    data object Shop : Screen
    data object Wordbook : Screen
    data object Boosters : Screen
    data object Daily : Screen
    data object Settings : Screen
    data object HowTo : Screen
    data class Quiz(val world: Int?, val slot: Int) : Screen
    data class Start(val level: Int) : Screen
    data class Play(val level: Int, val attempt: Int, val boosters: List<Booster>) : Screen
    data class Story(val land: Int, val part: String, val then: Screen) : Screen
    /** Update 1.1 mini games: the menu ([won] coins fly in after a round) and one round. */
    data class MiniGames(val won: Int = 0) : Screen
    data class MiniPlay(val game: com.retroraja.wordnoid.data.MiniGames.Game) : Screen
}

@Composable
fun WordnoidApp() {
    val context = LocalContext.current
    val activity = context as Activity
    val progress = remember { Progress(context) }
    val sounds = remember { SoundFx(context).also { Fx.sounds = it; it.voice = Voice(context) } }
    val music = remember { Music() }
    val haptics = remember { Haptics(context) }
    DisposableEffect(Unit) { onDispose { sounds.release(); sounds.voice?.release(); music.release() } }
    LaunchedEffect(progress.voice, progress.sound) { sounds.voice?.enabled = progress.voice && progress.sound }
    LaunchedEffect(progress.sound) { sounds.enabled = progress.sound }
    LaunchedEffect(progress.music) { music.enabled = progress.music }
    LaunchedEffect(progress.vibration) { haptics.enabled = progress.vibration }
    LaunchedEffect(Unit) { Reminders.schedule(context) }

    // Pause the music when the app goes to the background; App Open ad when coming back after a while.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val obs = LifecycleEventObserver { _, e ->
            // Music stops in the background (home button, screen off, an ad) and comes back once on return.
            if (e == Lifecycle.Event.ON_PAUSE || e == Lifecycle.Event.ON_STOP) { music.pauseAll(); sounds.voice?.stop(); if (e == Lifecycle.Event.ON_PAUSE) Ads.onPause() }
            if (e == Lifecycle.Event.ON_RESUME) {
                activity.requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                music.resume()
                Ads.onResume(activity)
            }
        }
        lifecycle.addObserver(obs)
        onDispose { lifecycle.removeObserver(obs) }
    }

    // Ask for notification permission once (Android 13+), after the first-time welcome.
    val notifPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}

    var dict by remember { mutableStateOf<Dictionary?>(null) }
    LaunchedEffect(Unit) { dict = Words.load(context) }

    var screen by remember { mutableStateOf<Screen>(Screen.Intro) }
    var back by remember { mutableStateOf<Screen>(Screen.Town) }
    var attempts by remember { mutableIntStateOf(0) }
    // Levels 1-3: the player arrives in town straight from the level (coins and bricks fly in, then build).
    var arrival by remember { mutableStateOf<TownArrival?>(null) }
    // Which Daily Gifts tab to open (the mini quiz returns to Challenges).
    var dailyTab by remember { mutableIntStateOf(0) }

    LaunchedEffect(screen) {
        music.play(
            when (screen) {
                is Screen.Play -> Music.Piece.LEVEL
                Screen.Town, Screen.Intro, Screen.FirstTime -> Music.Piece.HOME
                else -> Music.Piece.MAP
            }
        )
    }

    // Ads start only after the intro and the birth-year question (child-safe settings), a moment after Town shows.
    val inMenus = screen != Screen.Intro && screen != Screen.FirstTime
    LaunchedEffect(inMenus) {
        if (inMenus) { kotlinx.coroutines.delay(2500); try { Ads.start(activity, progress) } catch (_: Throwable) {} }
    }

    fun go(s: Screen) { back = screen; screen = s }
    /** A story moment the first time only (the land prize is given inside). */
    fun storyOr(land: Int, part: String, then: Screen): Screen = if (!progress.seen(Story.seenKey(land, part))) Screen.Story(land, part, then) else then
    /** The first level of a new land starts with that land's story intro. */
    fun startLevel(n: Int): Screen = storyIntroLand(n)?.let { storyOr(it, "intro", Screen.Start(n)) } ?: Screen.Start(n)
    fun levelScreen(n: Int): Screen = Screen.World(((n - 1) / 10).coerceIn(0, WORLDS.size - 1))

    // 3D scenes live behind only these screens; everywhere else the 3D layer is just for effects.
    LaunchedEffect(screen) {
        if (screen != Screen.Intro && screen != Screen.FirstTime && screen != Screen.Town && screen !is Screen.Quiz && screen != Screen.Map && screen != Screen.Daily && !(screen is Screen.Start && Fx.ok)) Fx.backdrop(null)
    }

    // Back on the home screen asks before leaving.
    var leaveAsk by remember { mutableStateOf(false) }
    BackHandler(enabled = screen == Screen.Town) { leaveAsk = !leaveAsk }

    BackHandler(enabled = screen != Screen.Town) {
        screen = when (val s = screen) {
            is Screen.Play, is Screen.Start -> levelScreen((s as? Screen.Play)?.level ?: (s as Screen.Start).level)
            is Screen.World -> Screen.Map
            is Screen.Quiz -> if (s.world != null) Screen.World(s.world) else Screen.Daily
            Screen.HowTo -> Screen.Settings
            Screen.Intro, Screen.FirstTime -> screen
            else -> Screen.Town
        }
    }

    CompositionLocalProvider(LocalTextStyle provides TextStyle(fontFamily = BodyFont)) {
        when (val s = screen) {
            Screen.Intro -> StudioIntro(sounds) { screen = if (progress.seen("first_time")) Screen.Town else Screen.FirstTime }
            Screen.FirstTime -> FirstTimeScreen(progress) {
                progress.markSeen("first_time")
                progress.markSeen("welcome_build3")
                progress.markSeen("welcome_update1")
                progress.markSeen("welcome_update11")
                if (Build.VERSION.SDK_INT >= 33) notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                // New players go straight into the Level 1 demo.
                screen = if (progress.unlocked <= 1 && dict != null) storyOr(0, "intro", Screen.Play(1, ++attempts, emptyList())) else Screen.Town
            }
            Screen.Town -> TownScreen(
                ready = dict != null, progress = progress, sounds = sounds,
                onPlay = { val n = progress.unlocked.coerceAtMost(Levels.all.size); screen = startLevel(n) },
                onMap = { screen = Screen.Map },
                onShop = { go(Screen.Shop) },
                onBoosters = { go(Screen.Boosters) },
                onWordbook = { go(Screen.Wordbook) },
                onDaily = { tab -> dailyTab = tab; go(Screen.Daily) },
                onSettings = { go(Screen.Settings) },
                onMiniGames = { go(Screen.MiniGames()) },
                onQuit = { leaveAsk = true },
                arrival = arrival,
                onArrivalNext = { n -> arrival = null; screen = if (Levels.get(n) != null) startLevel(n) else Screen.Town },
                onLandComplete = { d -> screen = storyOr(d, "complete", Screen.Town) },
            )
            Screen.Map -> LevelMapScreen(
                progress, sounds, onTown = { screen = Screen.Town }, onWorld = { screen = Screen.World(it) },
                onLevel = { screen = startLevel(it) }, onQuiz = { w, slot -> screen = Screen.Quiz(w, slot) },
            )
            is Screen.World, is Screen.Start -> {
                val w = if (s is Screen.World) s.world else ((s as Screen.Start).level - 1) / 10
                // In 3D a world is the island on the 3D map, flown down to (no flat level grid).
                if (s is Screen.World && Fx.ok) LevelMapScreen(
                    progress, sounds, onTown = { screen = Screen.Town }, onWorld = { screen = Screen.World(it) },
                    zoomTo = w, onLevel = { screen = startLevel(it) }, onQuiz = { ww, slot -> screen = Screen.Quiz(ww, slot) },
                )
                // In 3D the level start is its own full screen (floating tiles behind a big card).
                else if (s is Screen.World || !Fx.ok) WorldScreen(
                    w, progress, sounds,
                    onBack = { screen = Screen.Map },
                    onTown = { screen = Screen.Town },
                    onLevel = { screen = startLevel(it) },
                    onQuiz = { slot -> screen = Screen.Quiz(w, slot) },
                )
                if (s is Screen.Start) {
                    val level = Levels.get(s.level)
                    if (level != null) LevelStartCard(
                        level, progress, sounds,
                        onPlay = { boosters -> screen = Screen.Play(s.level, ++attempts, boosters) },
                        onClose = { screen = Screen.World(w) },
                    )
                }
            }
            Screen.Shop -> ShopScreen(progress, sounds, onBack = { screen = back })
            Screen.Wordbook -> WordbookScreen(progress, onBack = { screen = back })
            Screen.Boosters -> BoostersGuide(progress, onBack = { screen = back })
            Screen.Daily -> DailyGiftsScreen(progress, sounds, onBack = { screen = Screen.Town })
            is Screen.MiniGames -> MiniGamesScreen(progress, sounds, s.won, onBack = { screen = Screen.Town }, onPlay = { g -> screen = Screen.MiniPlay(g) })
            is Screen.MiniPlay -> key(s) { MiniPlayScreen(s.game, progress, sounds, onDone = { n -> screen = Screen.MiniGames(n) }) }
            Screen.Settings -> SettingsScreen(progress, sounds, onBack = { screen = Screen.Town }, onHowToPlay = { screen = Screen.HowTo })
            Screen.HowTo -> HowToPlayScreen(progress, onBack = { screen = Screen.Settings })
            is Screen.Quiz -> QuizScreen(
                s.world, s.slot, progress, dict, sounds,
                onClose = { screen = if (s.world != null) Screen.World(s.world) else Screen.Daily },
                onFinished = { right -> if (s.world == null && right >= 2) Daily.report(progress, Daily.Kind.QUIZ) },
            )
            // key: a story that follows another story (boss beaten -> next land's intro) must start fresh,
            // or its scene never loads (black screen with only Skip, Level 10 bug).
            is Screen.Story -> key(s.land, s.part) { StoryScreen(progress, sounds, s.land, s.part, onDone = { screen = s.then }) }
            is Screen.Play -> {
                val level = Levels.get(s.level)
                val d = dict
                if (level == null || d == null) screen = Screen.Town
                else key(s.level, s.attempt) {
                    GameScreen(
                        level = level, dict = d, progress = progress, sounds = sounds, haptics = haptics,
                        startBoosters = s.boosters,
                        onMap = { screen = levelScreen(s.level) },
                        onTown = {
                            // The "boss beaten" story only after a win (not when leaving a boss level from the pause menu).
                            val won = progress.unlocked > s.level
                            val bossLand = if (level.boss && won) storyBossLand(s.level) else null
                            screen = if (bossLand != null) storyOr(bossLand, "boss", Screen.Town) else Screen.Town
                            if (level.boss && won) askReview(activity, progress)
                        },
                        onRestart = { screen = Screen.Start(s.level) },
                        onNext = { n ->
                            // After the 4th and 8th level of a world, it's Quiz Time.
                            val inWorld = (s.level - 1) % 10
                            val w = (s.level - 1) / 10
                            val quiz = (inWorld == 3 && progress.quizScore(w, 0) < 0) || (inWorld == 7 && progress.quizScore(w, 1) < 0)
                            // Gentle build gate: a town task was ready on 3 win screens in a row and the player went on each time,
                            // so this time Tiko takes them to the town to build it (one tap), then on to the next level.
                            val gate = !quiz && !level.boss && Levels.get(n) != null && canBuildNow(progress) && ++progress.buildSkips >= 3
                            if (!canBuildNow(progress)) progress.buildSkips = 0
                            val to = when {
                                inWorld == 3 && progress.quizScore(w, 0) < 0 -> Screen.Quiz(w, 0)
                                inWorld == 7 && progress.quizScore(w, 1) < 0 -> Screen.Quiz(w, 1)
                                Levels.get(n) != null -> startLevel(n)
                                else -> Screen.Town
                            }
                            if (gate) {
                                progress.buildSkips = 0
                                arrival = TownArrival(s.level, 0, 0)
                                screen = Screen.Town
                            } else screen = storyBossLand(s.level)?.takeIf { level.boss }?.let { storyOr(it, "boss", to) } ?: to
                        },
                        onAutoTown = { coins, bricks -> arrival = TownArrival(s.level, coins, bricks); screen = Screen.Town },
                    )
                }
            }
        }
        if (leaveAsk && screen == Screen.Town) LeaveDialog(onYes = { activity.finish() }, onNo = { leaveAsk = false })
        // First live release: boosters are now max 3 of each. Players who had more got coins for the extras (told once).
        var capCoins by remember { mutableIntStateOf(progress.capUpgradeCoins) }
        if (capCoins > 0 && screen == Screen.Town) DimBox {
            Column(Modifier.width(420.dp).arcadePanel().padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                ArcadeText("New rule!", 26.sp, Palette.gold)
                Text("You can keep up to ${Progress.MAX_BOOSTER} of each booster.\nYour extra boosters became coins:", color = Color.White, fontSize = 15.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                Text("🪙 +$capCoins", color = Palette.gold, fontSize = 30.sp, fontWeight = Heavy)
                ArcadeButton("Great!") { progress.clearCapUpgradeCoins(); capCoins = 0 }
            }
        }
        // Select + Match update: the new way to make words, told once to players who had the old game.
        if (capCoins <= 0 && progress.selectMatchCard && screen == Screen.Town) DimBox {
            Column(Modifier.width(440.dp).arcadePanel().padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                ArcadeText("New way to play!", 26.sp, Palette.gold)
                Text("Words don't match by themselves any more.\nSwipe to swap tiles. Then tap the letters of a word\nand press MATCH. Matching is free!",
                    color = Color.White, fontSize = 15.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                val c = progress.selectMatchCoins
                if (c > 0) {
                    Text("Some boosters left the game. They became coins:", color = Color.White, fontSize = 14.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                    Text("🪙 +$c", color = Palette.gold, fontSize = 28.sp, fontWeight = Heavy)
                }
                ArcadeButton("Let's play!") { progress.clearSelectMatchCard() }
            }
        }
        CoinFlyLayer()
    }

}
