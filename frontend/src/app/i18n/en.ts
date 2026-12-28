// English UI strings. Source of truth for copy: 07-design/ui-spec.md (key names and en values copied verbatim).
//
// Constraints that shape this file:
// - No imports and erasable TypeScript only: frontend/scripts/scan-dist.mjs imports it directly with Node's type
//   stripping to scan every value for currency symbols and banned words (scan rules S5/S6).
// - Keys use dot notation. `err.<CODE>` / `notice.<CODE>` are the canonical keys for contract codes (C11); the ui-spec
//   screen keys (`act.err.notYourTurn`, `gate.minor.title`, ...) are aliases holding the same string. The alias pairs
//   are checked in __tests__/i18n-codes.test.ts so they cannot drift apart.
// - `{x}` placeholders are filled by useT with already formatted values (Intl), never raw numbers.
// - Keys marked "§D" are not in ui-spec yet (listed in 08-impl-notes/frontend.md for Jonnathan).
export const en = {
  // ---- shell ------------------------------------------------------------------------------------------------
  'brand.name': 'Checky Poker', // §D
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.listSep': ', ', // §D (joins card names and screen-reader fragments)
  'footer.disclosure': 'Play money only — no cash value · Not gambling · 18+',
  'lang.name.en': 'English', // §D (endonym, same in every UI language)
  'lang.name.ja': '日本語', // §D
  'storage.unavailable':
    "This browser isn't letting Checky Poker save data (private mode or storage turned off). You can still play, but hands won't be kept.",
  'notFound.title': "This page doesn't exist",
  'notFound.cta': 'Go home',
  'boot.title': "Checky Poker couldn't start",
  'boot.body':
    'Your browser may be out of date or blocking scripts. Update it or try another browser, then reload.',
  'boot.reload': 'Reload', // §D (X-01 boot failure button; same word as gate.minor.reload)
  'fail.details': 'Details',
  'fail.copyDiag': 'Copy diagnostics',

  // ---- gate (G-01, G-02, G-03) -----------------------------------------------------------------------------
  'gate.title': 'Before you play',
  'gate.dest.join': "You're joining a friend's room",
  'gate.dest.replay': "You're opening a shared hand",
  'gate.dest.practice': "You're starting a practice game",
  'gate.dest.arena': "You're about to watch bots play",
  'gate.item.age': 'For adults only: 18 or older, or the age of majority where you live if that is higher.', // w5-r4-design-pre §1.5
  'gate.item.region':
    "Officially offered only in Japan, the United States and Canada. Elsewhere it isn't officially supported, and in some countries it isn't offered at all. Check your local laws.", // w5-r4-design-pre §1.3 (also the landing footer)
  'gate.item.chips':
    "Chips are play money. They have no cash value and can't be bought, sold, exchanged or given to anyone.",
  'gate.item.noMoney': 'Never bet real money on a game here.',
  'gate.item.notGambling': "This is not gambling. It's a free game to play with friends.",
  'gate.cta.adult': 'I meet the age requirement — continue', // w5-r4-design-pre §1.5
  'gate.cta.minor': "I don't meet the age requirement",
  'gate.legal': "By continuing, you agree to the {terms} and confirm you've read the {privacy}.", // w5-r4-design-pre §1.7 ({terms}/{privacy} = links)
  'gate.storageWarn':
    "This browser isn't letting Checky Poker save everything (private mode or storage turned off), so next time we may ask again and your hand history and settings may not be kept.",
  'gate.minor.title': 'Checky Poker is for adults',
  'gate.minor.body':
    'You need to be 18 or older, or the age of majority where you live if that is higher. Nothing was saved — if you chose this by mistake, reload the page.',
  'gate.minor.reload': 'Reload',
  'gate.adult.title': 'One more step',
  'gate.adult.continue': 'Continue',

  // ---- profile (P-01, S-01) --------------------------------------------------------------------------------
  'profile.title': 'What should we call you?',
  'profile.nickname': 'Nickname',
  'profile.hint': '1–16 characters. Shown at the table.',
  'profile.privacy': 'Saved only in this browser. No account.',
  'profile.shuffle': 'Shuffle avatar',
  'profile.continue': 'Continue',
  'profile.err.empty': 'Enter a nickname.',
  'profile.err.spaces': "A nickname can't be only spaces.",
  'profile.err.long': 'Use 16 characters or fewer.',
  'profile.cleaned': 'Hidden characters were removed. Your nickname will look like this.', // w5-r4-design-pre §3.1 (R3-L19)

  // ---- home (H-01) -----------------------------------------------------------------------------------------
  'home.hi': 'Hi, {name}',
  'home.edit': 'Edit',
  'home.practice.title': 'Practice',
  'home.practice.body': 'Play house bots right now. No key needed, works offline.',

  // ---- settings (S-01) -------------------------------------------------------------------------------------
  'settings.title': 'Settings',
  'settings.profile': 'Profile',
  'settings.profile.note': 'Changes apply from the next room you join.',
  'settings.language': 'Language',
  'settings.saved': 'Saved',

  // ---- sound and chip unit (S-01, TopBar, table HUD — 1.0.4-p10) ----------------------------------------------
  'sound.title': 'Sound',
  'sound.titleMuted': 'Sound, muted',
  'sound.mute': 'Mute sound',
  'sound.music': 'Music volume',
  'sound.effects': 'Effects volume',
  'settings.table': 'Table',
  'chips.unit': 'Show amounts in',
  'chips.unit.chips': 'Chips',
  'chips.unit.bb': 'Big blinds (BB)',
  'chips.unit.note': 'BB counts amounts in big blinds. At blinds of 50/100, a stack of 1,250 reads as 12.5 BB.',
  'chips.showBb': 'Show amounts in BB',
  'seat.sr.bb': 'Seat {n}, {name}, {chips}{status}',
  'sizer.amount.bb': 'Amount in BB',
  'sizer.exactChips': '{n} chips',

  // ---- practice setup (PR-01) ------------------------------------------------------------------------------
  'practice.title': 'Practice',
  'practice.bots': 'Bots',
  'practice.style': 'Bot style',
  'practice.turn': 'Time per turn',
  'practice.turn.none': 'No limit',
  'practice.turn.none.help': 'Take as long as you need. Bots still play at their usual pace.',
  'practice.liveOdds': 'Show live odds',
  'practice.offline': 'Works offline once this page has loaded.',
  'practice.cta': 'Deal me in',
  'practice.crash.title': 'The practice table stopped unexpectedly',
  'practice.crash.body': 'The game engine in this tab stopped. Start again to keep playing.',
  'practice.crash.cta': 'Start again',
  'create.turn.opt': '{s}s',
  'create.turn.opt.sr': '{s} seconds',
  'style.balanced': 'Balanced',
  'style.aggressive': 'Aggressive',
  'style.tight': 'Tight',

  // ---- table (T-01) ----------------------------------------------------------------------------------------
  'table.leave': 'Leave',
  'table.roomChip.practice': 'Practice · {sb}/{bb}',
  'table.menu.open': 'Open table menu',
  'table.yourTurn': 'Your turn',
  'table.secondsLeft': '{s}s',
  'table.toCall': 'To call {n}',
  'table.pot': 'Pot',
  'table.fold': 'Fold',
  'table.check': 'Check',
  'table.call': 'Call {n}',
  'table.bet': 'Bet…',
  'table.raise': 'Raise…',
  'table.betFrom': 'from {n}',
  'table.sitout.body': "You're sitting out. Your chips are kept.",
  'table.sitIn': 'Sit back in',
  'table.paused': 'Paused by the host',
  'table.paused.self': 'Paused',
  'table.paused.sitOut': "Paused while you're sitting out",
  'table.pausing': 'Pausing before the next hand',
  'table.pauseCancelled': 'Pause cancelled',
  'table.waitingPlayers': 'Waiting for players',
  'table.nextHand': 'Next hand in {s}',
  'table.pause': 'Pause',
  'table.resume': 'Resume',
  'table.keepPlaying': 'Keep playing',
  'table.sr.turn': 'Your turn. To call {n}.', // §D (TableAnnouncer, ui-spec T-01 interaction sample)
  'table.sr.secondsLeft': '{s} seconds left', // §D (assertive 5-second warning)
  'table.sr.action': '{name}: {action}', // §D (other seats' actions, polite)
  'sizer.min': 'Min',
  'sizer.allInWord': 'All-in',
  'sizer.halfPot': '½ pot',
  'sizer.threeQuarterPot': '¾ pot',
  'sizer.pot': 'Pot',
  'sizer.allIn': 'All-in {n}',
  'sizer.amount': 'Amount',
  'sizer.confirm.raise': 'Raise to {n}',
  'sizer.confirm.bet': 'Bet {n}',
  'sizer.confirm.allIn': 'All-in {n}',
  'sizer.back': 'Back',
  'sizer.err.min': 'Minimum raise is {n}.',
  'sizer.err.minBet': 'Minimum bet is {n}.',
  'sizer.err.digits': 'Enter numbers only.', // §D (BetSizer: text other than digits, review M3)
  'sizer.clampAllIn': "That's all your chips — All-in.",
  'act.err.notYourTurn': "It's not your turn.",
  'act.err.illegal': "That move isn't allowed right now.",
  'act.sending': 'Sending…',
  'act.timeout.check': 'Time ran out — you checked.',
  'act.timeout.fold': 'Time ran out — you folded.',
  'pre.checkFold': 'Check/Fold',
  'pre.checkFold.hint': "Checks if it can, folds if it can't.",
  'seat.you': 'You',
  'seat.folded': 'Folded',
  'seat.allIn': 'All-in',
  'seat.sittingOut': 'Sitting out',
  'seat.reconnecting': 'Reconnecting…',
  'seat.joinsNext': 'Joins next hand',
  'seat.thinking': 'Thinking…',
  'seat.open': 'Open seat',
  'seat.sr': 'Seat {n}, {name}, {chips} chips{status}',
  'seat.sr.toAct': ', to act',
  'seat.sr.left': ', {s} seconds left',
  'bot.houseNames': 'Moss|Vera|Otis|June|Rook|Finn', // six names, split on | (bots/house-names)
  'bot.badge.house': 'House',
  'odds.win': 'Win chance',
  'odds.vs': 'vs {n} random hands',
  'odds.potOdds': 'Pot odds',
  'odds.needed': 'Needed to call',
  'odds.value.exact': '{v}%',
  'odds.value.mc': '≈{v}%',
  'odds.estimate': 'Estimate ±{hw}%',
  'odds.estimate.noHw': 'Estimate',
  'odds.sr.exact': '{v} percent, exact',
  'odds.sr.mc': 'about {v} percent, estimate, usually within {hw} points',
  'odds.sr.mcNoHw': 'about {v} percent, estimate',
  'odds.estimate.tip': 'Estimated from {samples} random boards — usually within ±{hw} points.',
  'leave.title': 'Leave the table?',
  'leave.body':
    'Your hand will be folded and your seat opens up. If you come back, you start again with {chips} chips.',
  'leave.allIn': "You're all-in, so you stay in this pot until it's decided.",
  'leave.stay': 'Stay',
  'leave.cta': 'Leave',

  // ---- cards and hand ranks (ui-spec 0.6) ------------------------------------------------------------------
  'card.label': '{rank} of {suit}',
  'card.suit.s': 'spades',
  'card.suit.h': 'hearts',
  'card.suit.d': 'diamonds',
  'card.suit.c': 'clubs',
  'card.back': 'Face-down card',
  'board.label': 'Board: {cards}',
  'board.empty': 'Board: no cards yet',
  // Key names follow the contract RankCode (AF-10): trips <- ui-spec three_of_a_kind, quads <- four_of_a_kind.
  'rank.high_card': '{r1} high',
  'rank.pair': 'Pair of {rs1}',
  'rank.two_pair': 'Two pair, {rs1} and {rs2}',
  'rank.trips': 'Three of a kind, {rs1}',
  'rank.straight': 'Straight, {r1} high',
  'rank.flush': 'Flush, {r1} high',
  'rank.full_house': 'Full house, {rs1} full of {rs2}',
  'rank.quads': 'Four of a kind, {rs1}',
  'rank.straight_flush': 'Straight flush, {r1} high',
  'rank.royal_flush': 'Royal flush',
  'rank.r.A': 'Ace',
  'rank.r.K': 'King',
  'rank.r.Q': 'Queen',
  'rank.r.J': 'Jack',
  'rank.r.T': '10',
  'rank.r.9': '9',
  'rank.r.8': '8',
  'rank.r.7': '7',
  'rank.r.6': '6',
  'rank.r.5': '5',
  'rank.r.4': '4',
  'rank.r.3': '3',
  'rank.r.2': '2',
  'rank.rs.A': 'Aces',
  'rank.rs.K': 'Kings',
  'rank.rs.Q': 'Queens',
  'rank.rs.J': 'Jacks',
  'rank.rs.T': '10s',
  'rank.rs.9': '9s',
  'rank.rs.8': '8s',
  'rank.rs.7': '7s',
  'rank.rs.6': '6s',
  'rank.rs.5': '5s',
  'rank.rs.4': '4s',
  'rank.rs.3': '3s',
  'rank.rs.2': '2s',

  // ---- result (T-02 HandResult) ----------------------------------------------------------------------------
  'result.main': 'Main pot {n} → {winners}',
  'result.side': 'Side pot {n} → {winners}',
  'result.returned': 'Returned {n} → {name} (not called)',
  'result.split': 'Split',
  'result.wins': '{name} wins {n}',
  'result.youWin': 'You win {n}',
  'result.splits': '{names} split {n}',
  'result.handRank': '{rank}',
  'result.noShowdown': "No showdown — people's cards stay hidden.",
  'action.check': 'Checked',
  'action.call': 'Called {n}',
  'action.bet': 'Bet {n}',
  'action.raise': 'Raised to {n}',
  'action.fold': 'Folded',
  'action.allIn': 'All-in {n}',

  // ---- table menu (T-05, practice sections) ----------------------------------------------------------------
  'menu.room': 'Room',
  // ui-spec uses `menu.blinds` for both this info line and the host's "Change blinds" (§D collision note for 2-3).
  'menu.blinds': 'Blinds {sb}/{bb}',
  'menu.stack': 'Starting chips {chips}',
  'menu.turn': 'Time per turn {s}s',
  'menu.turn.none': 'Time per turn: No limit',
  'menu.noCash': 'Chips are play money — no cash value',
  'menu.game': 'Game',
  'menu.liveOdds': 'Live odds',
  'menu.chatter': 'Bot chatter',
  'menu.chatter.on': 'Bots talk at the table',
  'menu.chatter.off': 'Bots stay quiet',
  'menu.pause': 'Pause after this hand',
  'menu.resume': 'Resume',
  'menu.you': 'You',
  'menu.leave': 'Leave table',
  'menu.help': 'Help',
  'menu.shortcuts': 'Keyboard shortcuts',
  // Shortcut names (the table menu lists them after their key) and the key editor (S-01 #shortcuts, T-05 — 1.0.4-p12).
  'shortcut.call': 'Check or call',
  'shortcut.raise': 'Bet or raise',
  'shortcut.unit': 'Chips or BB',
  'shortcut.pause': 'Pause or resume',
  'shortcut.thoughts': 'Show or hide bot thoughts',
  'shortcuts.on': 'Use shortcuts at the table',
  'shortcuts.note': 'Pausing by key works in practice and when you watch bots.',
  'shortcuts.edit': 'Change keys',
  'shortcuts.press': 'Press a key…',
  'shortcuts.only': 'Use a letter, number or symbol key.',
  'shortcuts.set': '{action}: {key}',
  'shortcuts.swapped': '{action}: {key}. That key was in use, so {other} is now {old}.',
  'shortcuts.reset': 'Reset to defaults',
  'shortcuts.resetDone': 'The default keys are back.',

  // ---- refill (T-06) ---------------------------------------------------------------------------------------
  'refill.title': 'Out of chips',
  'refill.body': 'Get {chips} chips again — free, as many times as you like.',
  'refill.cta': 'Get chips again',
  'refill.done': 'You have {chips} chips.',
  'refill.missed': "You're sitting out until you get chips.",

  // ---- engine invariant (X-01) — wording per contract MA-R1-06 / p1 change note section 3 (Jonnathan follow-up) --
  'invariant.title': 'Something went wrong, so we cancelled this hand', // ui-spec X-01 (W5 R0 canonical wording)
  'invariant.body':
    "Chips are back to where they were when the hand started, and the game is paused. Resume when you're ready. If you can, report the problem on GitHub with the diagnostics.",

  // ---- notices.v1 (13) -------------------------------------------------------------------------------------
  'notice.N-BLINDS-NEXT': 'Blinds {sb}/{bb} from the next hand',
  'notice.N-CLOSING-AFTER-HAND': 'The host will close the room after this hand.',
  'notice.N-PAUSED': 'Paused by the host',
  'notice.N-RESUMED': 'The host resumed the game.',
  'notice.N-KICKED': 'The host removed you from this room',
  'notice.N-OTHER-TAB': 'This room is open in another tab',
  'notice.N-BOT-NEXT-HAND': '{name} joins from the next hand.',
  'notice.N-BOT-NEXT-HAND.remove': '{name} leaves after this hand.',
  'notice.N-BOT-NEXT-HAND.update': '{name} changes from the next hand.',
  'notice.N-SETTINGS': 'Live odds turned on — everyone sees only their own.',
  'notice.N-SETTINGS.liveOff': 'Live odds turned off.',
  'notice.N-SETTINGS.chatterOff': 'Bots will stay quiet.',
  'notice.N-SETTINGS.chatterOn': 'Bots can talk again.',
  'notice.N-SITOUT-STRIKES': "You timed out 3 times in a row, so you're sitting out.",
  'notice.N-LLM-CAP': 'AI call limit reached ({cap}). Bots now use house rules.',
  'notice.N-LLM-KEY': '{provider} rejected your key, so {name} now uses house rules. Check your key in Settings.',
  'notice.N-HOST-ISOLATED': "You're offline. If you don't reconnect within {s} seconds, the room ends for everyone.",
  'notice.N-REFILL-HINT': 'Out of chips',

  // ---- errors.v1, surface != silent (53). Each value is the ui-spec string of the screen key in the comment. ----
  'err.E-ACT-AMOUNT': 'Minimum raise is {n}.', // sizer.err.min
  'err.E-ACT-ILLEGAL': "That move isn't allowed right now.", // act.err.illegal
  'err.E-ACT-NOT-YOUR-TURN': "It's not your turn.", // act.err.notYourTurn
  'err.E-CHAT-BLOCKED': "You can't send messages in this room.", // chat.err.blocked
  'err.E-CHAT-RATE': 'Wait a moment before sending again.', // chat.err.rate
  'err.E-CHAT-TOO-LONG': 'Messages can be up to 200 characters.', // chat.err.long
  'err.E-COACH-FILTERED': "Some sentences had numbers that didn't match the calculation, so we removed them.", // coach.filtered
  'err.E-COACH-MOSTLY-FILTERED': "The explanation didn't match the numbers, so we hid it. Try again.", // coach.mostly
  'err.E-ENG-INVARIANT': 'Something went wrong, so we cancelled this hand', // invariant.title
  'err.E-GATE-UNDERAGE': 'Checky Poker is for adults', // gate.minor.title
  'err.E-JOIN-CODE-FORMAT': "That code has a character we don't use. Codes use 2–9 and letters except I, L and O.", // home.code.err.chars
  'err.E-JOIN-FULL': 'This room is full', // R-05 full
  'err.E-JOIN-KICKED': 'The host removed you from this room', // R-05 kicked
  'err.E-JOIN-LOCKED': 'The host closed this room to new players', // R-05 locked
  'err.E-JOIN-OTHER-TAB': 'This room is open in another tab', // R-05 other_tab
  'err.E-JOIN-VERSION': 'You and the host are on different versions', // R-05 version
  'err.E-KEY-STORAGE': "This browser won't let us save the key. It works until you close this tab.", // keys.err.storage
  'err.E-LLM-AUTH': 'That key was rejected. Check that you copied the whole key.', // keys.err.auth
  'err.E-LLM-CAP': 'AI call limit reached ({cap}). Bots now use house rules.', // N-LLM-CAP banner
  'err.E-LLM-FORBIDDEN': "This key can't use this model. Check model access or your region in the provider console.", // keys.err.forbidden
  'err.E-LLM-LOCAL-BLOCKED': 'The browser or Ollama blocked the request. Check both steps above.', // local.err
  'err.E-LLM-NETWORK': "Couldn't reach the provider. Check your connection or blocker extensions.", // keys.err.network
  'err.E-LLM-NO-KEY': 'Add an AI key first', // addSeat.ai.noKey
  'err.E-LLM-RATE': 'The provider reports a usage limit or billing problem. Check your provider console.', // keys.err.rate
  'err.E-LLM-SERVER': 'The provider is having problems. Try again in a few minutes.', // keys.err.server
  'err.E-LLM-TIMEOUT': 'The provider took more than 10 seconds to answer.', // keys.err.timeout
  'err.E-NET-HOST-GONE': "The host didn't come back, so the room ended", // closed.title.host_lost
  'err.E-NET-HOST-LOST': "The host's connection dropped", // hostLost.title
  'err.E-NET-HOST-NOT-FOUND': "Can't find this room", // fail.room
  'err.E-NET-ICE-FAILED': 'This network blocks direct connections', // fail.direct
  'err.E-NET-OFFLINE': "You're offline. Reconnecting when the network is back.", // table.offline
  'err.E-NET-RELAY-REGISTER': "Can't reach the public connection helpers", // fail.relay
  'err.E-NET-RELAY-UNREACHABLE': "Can't reach the public connection helpers", // fail.relay
  'err.E-NET-SEAT-TIMEOUT': "The host didn't answer", // fail.seat
  'err.E-PROFILE-NICK-INVALID': '1–16 characters. Shown at the table.', // profile.hint
  'err.E-PROJ-ARENA-DENIED': "The bots-only view isn't available in this room.", // arena.denied
  'err.E-ROOM-SEATS-FULL': 'All seats are taken.', // err.seatsFull (T-04)
  'err.E-ROOM-START-MIN-PLAYERS': 'Needs 2 players with chips — bots count.', // invite.start.disabled
  'err.E-SHR-CORRUPT': 'This link is damaged', // linkErr.corrupt.title
  'err.E-SHR-NEWER': 'This link was made with a newer version', // linkErr.newer.title
  'err.E-SHR-TOO-LONG': 'This link is long and may get cut off in some messengers.', // share.long
  'err.E-SHR-UNSUPPORTED': "This browser can't open shared hands", // linkErr.unsupported.title
  'err.E-STO-BLOCKED': 'An older Checky Poker tab is open. Close other tabs and reload.', // storage.blocked
  'err.E-STO-IMPORT-CORRUPT': "The file is damaged and couldn't be read.", // data.import.err.corrupt
  'err.E-STO-IMPORT-FORMAT': "This file isn't a Checky Poker export.", // data.import.err.format
  'err.E-STO-IMPORT-NEWER': 'This file is from a newer version. Reload the page to update, then import again.', // data.import.err.newer
  'err.E-STO-QUOTA': 'Storage is full. Export your history, then free up browser storage.', // storage.quota
  'err.E-STO-UNAVAILABLE':
    "This browser isn't letting Checky Poker save data (private mode or storage turned off). You can still play, but hands won't be kept.", // storage.unavailable
  'err.E-STO-WIPE-FAILED': "Some data couldn't be deleted. Close other Checky Poker tabs and try again.", // wipe.err
  'err.E-UI-BOOT': "Checky Poker couldn't start", // boot.title
  'err.E-UI-CLIPBOARD': "Couldn't copy. The link is selected — copy it yourself.", // invite.clipboardFail
  'err.E-UI-NOT-FOUND': "This page doesn't exist", // notFound.title
  'err.E-WORKER-CRASH': 'The practice table stopped unexpectedly', // practice.crash.title

  // ---- friend room (story 2-3: H-01, P-01 confirm, R-01 ~ R-08, T-01/T-03/T-04/T-05 friend, S-03, X-01 load) ----
  'home.friends.title': 'Play with friends',
  'home.friends.body': 'Open a room and send one link. No sign-up for anyone.',
  'home.friends.meta': 'Add GPT, Claude or Gemini with your AI key — optional',
  'home.code.label': 'Have a room code?',
  'home.code.placeholder': 'XXXXX-XXXXX',
  'home.code.join': 'Join',
  'home.code.err.chars': "That code has a character we don't use. Codes use 2–9 and letters except I, L and O.", // alias of err.E-JOIN-CODE-FORMAT
  'home.code.err.length': 'Room codes are 10 characters.',
  'home.roomGone': 'Your room ended when this page reloaded. You can open a new one any time.',
  'home.joinIncomplete': 'This invite link is missing the room details. Ask for the link again, or enter the room code.',
  'profile.takeSeat': 'Join',
  'profile.confirm.title': 'Join as {name}?',
  'profile.confirm.change': 'Change nickname',
  'create.title': 'Open a room',
  'create.same': 'Same settings as the last room',
  'create.seats': 'Seats',
  'create.seats.help': 'Players and bots together, up to 6',
  'create.blinds': 'Blinds',
  'create.stack': 'Starting chips',
  'create.stack.help': '= {chips} chips',
  'create.turn': 'Time per turn',
  'create.keepOpen': 'Keep this window open — closing it ends the room. A computer works best.',
  'create.cta': 'Open room',
  'create.opening': 'Opening…',
  'invite.title': 'Waiting for friends',
  'invite.body': 'Send this link — or read the room code out loud.',
  'invite.copyLink': 'Copy link',
  'invite.copied': 'Copied',
  'invite.share': 'Share…',
  'invite.code': 'Room code',
  'invite.copyCode': 'Copy code',
  'invite.addBot': 'Add a bot while you wait',
  'invite.start': 'Start game',
  'invite.start.disabled': 'Needs 2 players with chips — bots count.', // alias of err.E-ROOM-START-MIN-PLAYERS
  'invite.clipboardFail': "Couldn't copy. The link is selected — copy it yourself.", // alias of err.E-UI-CLIPBOARD
  'invite.keepOpen': 'Closing this window ends the room.',
  'invite.waitingHost': 'Waiting for the host to start',
  'invite.link': 'Invite link', // accessible name of the read-only link field (R-02, T-05; w5-r1-design-pre 9.7)
  'join.title': 'Joining a room',
  'join.code': 'Room {code}',
  'join.step.find': 'Finding the room',
  'join.step.connect': 'Connecting to the host',
  'join.step.connect.turn': 'Trying another route', // reserved, not rendered: TURN has no step of its own (U-R1-7)
  'join.step.seat': 'Joining the table',
  'fail.relay.title': "Can't reach the public connection helpers", // alias of err.E-NET-RELAY-REGISTER / -UNREACHABLE
  'fail.relay.body': 'Checky Poker has no servers of its own — it uses public helpers to find rooms. None answered within 10 seconds.',
  'fail.relay.tips': 'Check your internet connection · Turn off ad or tracker blockers for this site · Try again in a minute', // tips: the ui-spec text; ConnectFailure splits it on " · " (en) / "・" (ja)
  'fail.room.title': "Can't find this room", // alias of err.E-NET-HOST-NOT-FOUND
  'fail.room.body': "The host may have closed the room, or their browser isn't connected right now.",
  'fail.room.tips': 'Ask the host if the room is still open · Check the room code', // tips: the ui-spec text; ConnectFailure splits it on " · " (en) / "・" (ja)
  'fail.direct.title': 'This network blocks direct connections', // alias of err.E-NET-ICE-FAILED
  'fail.direct.body': "We found the room, but your device and the host's can't connect directly on this network. This often happens on office, school or some mobile networks.",
  'fail.direct.tips': "Switch to another Wi-Fi or your phone's hotspot · Turn off your VPN · Ask the host to try another network", // tips: the ui-spec text; ConnectFailure splits it on " · " (en) / "・" (ja)
  'fail.seat.title': "The host didn't answer", // alias of err.E-NET-SEAT-TIMEOUT
  'fail.seat.body': "We reached the host's browser, but it didn't seat you in time. Their tab may be in the background or asleep.",
  'fail.seat.tips': 'Ask the host to bring the tab to the front · Try again', // tips: the ui-spec text; ConnectFailure splits it on " · " (en) / "・" (ja)
  'fail.tryThese': 'Try these',
  'fail.retry': 'Try again',
  'fail.practice': 'Practice alone',
  'fail.tips': 'Connection tips',
  'fail.diagNote': 'Error code, step timings, relay count and a network type guess. No IP address.',
  'err.E-JOIN-FULL.body': 'All seats are taken. Ask the host to free a seat or remove a bot.', // no seat count: H.REJECT carries none (SS5-AC1, w5-r1-design-pre 9.7)
  'err.E-JOIN-LOCKED.body': 'If you were already seated, rejoin from the same browser.',
  'err.E-JOIN-KICKED.body': "You can't rejoin this room, but you can open your own any time.",
  'err.E-JOIN-VERSION.body': 'Checky Poker was just updated. Both of you: reload the page, then open the link again.',
  'err.E-JOIN-OTHER-TAB.body': 'You can sit in one place at a time. Use the other tab, or move your seat here.',
  'reject.hostTab.title': "You're hosting this room in another tab",
  'reject.hostTab.body': "Go back to that tab to play. A host can't join their own room from a second tab.",
  'reject.openRoom': 'Open a room',
  'reject.reload': 'Reload',
  'reject.useHere': 'Use this tab',
  'hostLost.title': "The host's connection dropped", // alias of err.E-NET-HOST-LOST
  'hostLost.body': 'Waiting up to 30 seconds for them to come back. The game is paused — no one can act.',
  'hostLost.sr': '{s} seconds left',
  'hostLost.chatPaused': 'Chat is paused while the host reconnects.',
  'hostLost.back': 'The host is back — game on.',
  'closed.title.host_lost': "The host didn't come back, so the room ended", // alias of err.E-NET-HOST-GONE
  'closed.title.host_closed': 'The host closed the room',
  'closed.title.host_closed_now': 'The host closed the room',
  'closed.title.worker_fatal': 'The room stopped because of an error',
  'closed.voided': "The hand in progress was cancelled. Everyone's chips went back to where they were when it started.",
  'closed.col.seat': 'Seat',
  'closed.col.player': 'Player',
  'closed.col.chips': 'Chips',
  'closed.hands': 'Hands played: {n}',
  'closed.noCash': 'Chips are play money and have no cash value.',
  'closed.newRoom': 'Same settings, new room',
  'closed.home': 'Home',
  'close.title': 'Close the room?',
  'close.afterHand': 'After this hand (recommended)',
  'close.now': 'Now — this hand is cancelled and chips go back',
  'close.noHand': 'Everyone will see a summary of their chips.',
  'close.cta': 'Close room',
  'table.roomChip': 'Blinds {sb}/{bb} · {code}',
  'table.connected': 'Connected',
  'table.chat.open': 'Chat',
  'table.chat.openNew': 'Chat, {n} new',
  'table.thoughts.open': 'Bot thoughts',
  'table.thoughts.openNew': 'Bot thoughts, {n} new',
  'thoughts.show': 'Show bot thoughts',
  'thoughts.hide': 'Hide bot thoughts',
  'panel.show': 'Show side panel',
  'panel.hide': 'Hide side panel',
  'table.reconnecting': 'Reconnecting… Your seat is kept.',
  'table.offline': "You're offline. Reconnecting when the network is back.", // alias of err.E-NET-OFFLINE
  'table.backInSeat': "You're back in your seat.",
  'table.waitingNext': "You'll join from the next hand.",
  'table.cancelWait': 'Cancel',
  'table.waitingHost': 'Waiting for the host to start',
  'seat.add': 'Add seat',
  'chat.tab': 'Table talk',
  'chat.placeholder': 'Say something…',
  'chat.send': 'Send',
  'chat.empty': 'Say hi — or wait for the bots to start talking.',
  'chat.err.rate': 'Wait a moment before sending again.', // alias of err.E-CHAT-RATE
  'chat.err.long': 'Messages can be up to 200 characters.', // alias of err.E-CHAT-TOO-LONG
  'chat.err.blocked': "You can't send messages in this room.", // alias of err.E-CHAT-BLOCKED
  'chat.newMessages': 'New messages',
  'chat.sys.joined': '{name} joined',
  'chat.sys.left': '{name} left',
  'chat.sys.removed': '{name} was removed by the host',
  'chat.mute': 'Mute chat',
  'chat.unmute': 'Unmute',
  'chat.muted': 'Muted message',
  'addSeat.house': 'House bot',
  'addSeat.house.sub': 'Free · no key needed',
  'err.seatsFull': 'All seats are taken.', // alias of err.E-ROOM-SEATS-FULL
  'menu.copyInvite': 'Copy invite link',
  'menu.seats': 'Seats {n}/{max}',
  'menu.blinds.pending': '→ {sb}/{bb} next hand',
  // Friend-room Room section status line: two fixed sentences, no {on/off} slot — "everyone sees only their own" is
  // only true while odds are on (w5-r1-design-pre 9.7).
  'menu.liveOddsStatus': 'Live odds: on — everyone sees only their own',
  'menu.liveOddsStatus.off': 'Live odds: off',
  'menu.host': 'Host tools',
  'menu.lock': 'Lock room',
  'menu.lock.sub': 'Players already seated can still reconnect.',
  'menu.changeBlinds': 'Change blinds',
  'menu.changeBlinds.sub': 'From the next hand',
  'menu.close': 'Close room…',
  'menu.sitOut': 'Sit out',
  'menu.sitIn': 'Sit back in',
  'menu.fair': 'Is this fair?',
  'kick.title': 'Remove {name} from the room?',
  'kick.body': "Their hand is folded and they can't come back to this room.",
  'kick.cta': 'Remove',
  'kick.menu': 'Remove from room…', // seat Popover item (w5-r1-design-pre 9.7)
  'help.fair.title': 'Is this fair?',
  'help.fair.body': "The people you play against never receive your cards — not even in their browser's developer tools. If the host lets people who only watch see cards, everyone at the table is told so. The host's browser runs the game and hides cards too, but a host who really wanted to could still find them. AI bots' cards can show up in the host's developer tools, because the host's browser sends them to the AI provider. Play with people you trust.",
  'help.host.title': 'What happens if the host leaves?',
  'help.host.body': "The host's browser runs the game. If the host closes the tab or is disconnected for more than 30 seconds, the room ends for everyone: the hand in progress is cancelled and everyone's chips go back to where they were when it started. To go on without the host, they can make someone else the host first (table menu). Otherwise anyone can open a new room with the same settings. On phones, closing the tab may not ask for confirmation first.",
  'help.reconnect.title': 'Got disconnected?',
  'help.reconnect.body': 'Come back in the same browser — reload this tab or open the invite link again — and you get your seat, chips and cards back. A different browser or device comes in as someone new.',
  'help.gambling.title': 'Is this gambling?',
  'help.gambling.body': "No. Chips are play money with no cash value. They can't be bought, sold, exchanged or given away, and you can get more for free any time.",
  'help.connect.title': 'Connection tips',
  'help.connect.body': "Checky Poker connects browsers directly. If joining fails: try another Wi-Fi or your phone's hotspot, turn off VPNs and ad blockers for this site, and make sure the host's tab stays open and in front. Some networks block direct connections; on those, Checky Poker relays the encrypted game data through Cloudflare when it can. If that relay isn't available either, it can't connect on those networks.", // w5-r3-design-pre §6 (AC-24)
  'help.contact.title': 'Rules and reports', // w5-r4-design-pre §1.6 (S-03 sixth section)
  'help.contact.host': 'A host can remove a player: open the player\'s seat and choose "Remove from room…".',
  'settings.help': 'Help', // S-03 section heading (w5-r1-design-pre 9.7)
  'loadFail.title': "This screen didn't load",
  'loadFail.body': "The connection may have dropped, or Checky Poker was updated after you opened this tab. Try again. If it still doesn't load, reload the page to get the latest version.",
  'loadFail.offline': "You're not connected to the internet, and this screen hasn't been downloaded yet. Connect, then try again.",

  // ---- story 3-3 (R2): AI keys, bots, reveal, usage, arena — ui-spec values verbatim -------------------------
  // K-01 / K-02 (ui-spec-settings-landing). keys.err.* and local.err are aliases of err.E-LLM-* (i18n-codes test).
  'keys.title': 'AI keys',
  'keys.intro': 'Everything works without a key. Add one to seat GPT, Claude or Gemini and to get AI explanations.',
  'keys.n.local': 'Stored only in this browser.',
  'keys.n.provider': 'Sent only to the provider you choose.',
  'keys.n.billing': 'Usage is billed to your own account.',
  'keys.p.openai': 'OpenAI (GPT)',
  'keys.p.anthropic': 'Anthropic (Claude)',
  'keys.p.gemini': 'Google (Gemini)',
  'keys.p.local': 'Local (OpenAI-compatible)',
  'keys.status.none': 'Not set',
  'keys.status.saved': 'Saved',
  'keys.status.ok': 'Connected',
  'keys.status.error': "Didn't connect",
  'keys.saved.hint': 'Not tested since this page opened.',
  'keys.tabOnly': 'This tab only', // design-pre §11.1 (K-01 partial-state badge)
  'keys.field': 'API key',
  'keys.show': 'Show key',
  'keys.hide': 'Hide key',
  'keys.remember': 'Remember on this browser',
  'keys.remember.off': 'Forgotten when you close this tab.',
  'keys.remember.on': 'Kept until you delete it. Anyone using this browser could use it.',
  'keys.saveTest': 'Save and test',
  'keys.test': 'Test connection',
  'keys.testing': 'Testing…',
  'keys.ok': 'Connected · answered in {ms} ms',
  'keys.replace': 'Replace key',
  'keys.delete': 'Delete key…',
  'keys.get': 'Get a key',
  'keys.err.auth': 'That key was rejected. Check that you copied the whole key.', // alias of err.E-LLM-AUTH
  'keys.err.forbidden': "This key can't use this model. Check model access or your region in the provider console.", // alias of err.E-LLM-FORBIDDEN
  'keys.err.rate': 'The provider reports a usage limit or billing problem. Check your provider console.', // alias of err.E-LLM-RATE
  'keys.err.server': 'The provider is having problems. Try again in a few minutes.', // alias of err.E-LLM-SERVER
  'keys.err.network': "Couldn't reach the provider. Check your connection or blocker extensions.", // alias of err.E-LLM-NETWORK
  'keys.err.timeout': 'The provider took more than 10 seconds to answer.', // alias of err.E-LLM-TIMEOUT
  'keys.err.storage': "This browser won't let us save the key. It works until you close this tab.", // alias of err.E-KEY-STORAGE
  'keys.err.anthropicWorkspace': "This key isn't scoped to a workspace. In the Claude Console, create a key for a specific workspace, then paste it here.",
  'keys.tip.anthropic': 'When you create the key, choose a specific workspace.',
  'keys.del.title': 'Delete your {provider} key from this browser?',
  'keys.del.body': 'AI bots using it switch to house rules.',
  'keys.del.cta': 'Delete key',
  'keys.usageWhere': 'AI usage for a room is shown in the table menu while the room is open.',
  'keys.open': 'Open AI keys', // design-pre §11.1 (N-LLM-KEY banner action, CallCapNotice)
  'local.title': 'Local model (experimental)',
  'local.chrome': 'Checked in Chrome. Other browsers may block it.',
  'local.endpoint': 'Endpoint',
  'local.model': 'Model name',
  'local.step1': 'Let Ollama accept this site: set OLLAMA_ORIGINS to {origin} and restart Ollama.',
  'local.step2': 'When your browser asks to access devices on your local network, choose Allow.',
  'local.copy': 'Copy', // design-pre §11.1 (K-02 step 1 copy button)
  'local.err': 'The browser or Ollama blocked the request. Check both steps above.', // alias of err.E-LLM-LOCAL-BLOCKED
  'local.docs': 'Ollama docs',
  // T-04 add a seat, AI bot
  'addSeat.ai': 'AI bot',
  'addSeat.ai.sub': 'GPT, Claude, Gemini or a local model', // VITE_FEATURE_LOCAL_LLM on only
  'addSeat.ai.sub.cloud': 'GPT, Claude or Gemini', // flag off: Local cannot be picked (design-pre §11.3)
  'addSeat.ai.noKey': 'Add an AI key first', // alias of err.E-LLM-NO-KEY
  'addBot.title': 'Seat an AI bot',
  'addBot.provider': 'Provider',
  'addBot.model': 'Model',
  'addBot.otherModel': 'Other model…',
  'addBot.style': 'Style',
  'addBot.note': 'Joins from the next hand. Uses your AI key — calls are billed to your account.',
  'addBot.cta': 'Seat bot',
  'addBot.noKeyProvider': 'No key · Add key',
  'addBot.err.keyLike': 'This looks like an AI key. Model names are shown to everyone at the table, so enter only the model name.', // w5-r3-design-pre §12.3
  'addBot.err.refused': "Couldn't seat the bot. Check the model and try again.", // w5-r3-design-pre §12.3
  'addBot.err.changeRefused': "Couldn't change the bot. It keeps its current model and style — check the model and try again.", // w5-r4-design-pre §3.4
  'bot.remove': 'Remove bot',
  'bot.change': 'Change model or style',
  'bot.changeStyle': 'Change style', // design-pre §11.1 (house-bot Popover item)
  'bot.removeAfterHand': 'Leaves after this hand',
  'bot.badge.ai': 'AI · {provider}',
  'bot.badge.aiOnly': 'AI',
  'bot.provider.local': 'Local', // design-pre §11.1 (BotBadge provider name; GPT, Claude and Gemini are brand names)
  'seat.aiTip': "Runs on the host's AI key",
  'seat.backup': 'Backup move',
  'seat.backup.tip': "The AI didn't answer in time, so house rules decided this move.",
  // T-02 bot reveal
  'reveal.title': 'Bots show their cards',
  'reveal.hand': 'Hand #{no}',
  'reveal.thought': 'Thought',
  'reveal.won': 'Won {n}',
  'reveal.foldedPre': 'Folded before the flop',
  'reveal.foldedOn': 'Folded on the {street}',
  'reveal.lost': 'Lost at showdown',
  'reveal.backup': "Backup move — the AI didn't answer in time",
  'reveal.couldSee': 'What this bot could see',
  'reveal.couldSee.body': "Its own two cards, the board, everyone's bets and the last 10 chat lines. Never anyone else's cards.",
  'reveal.share': 'Share this hand',
  'reveal.expand': 'Show every decision',
  'reveal.collapse': 'Hide',
  'street.preflop': 'Preflop',
  'street.flop': 'Flop',
  'street.turn': 'Turn',
  'street.river': 'River',
  'calc.win': 'Win chance',
  'calc.vs': 'vs {n} random hands',
  'calc.potOdds': 'Pot odds',
  'calc.needed': 'Needed to call',
  'calc.spr': 'SPR',
  'calc.position': 'Position',
  'calc.inPosition': 'in position',
  'calc.outOfPosition': 'out of position',
  // T-03 bot thoughts tab, T-05 usage
  'chat.thoughtsTab': 'Bot thoughts',
  'chat.thoughtsEmpty': 'Bots reveal their cards and thoughts after each hand.',
  'chat.muteBots': 'Mute all bots',
  'menu.usage': 'AI usage',
  'usage.calls': 'AI calls in this room {n} / {cap}',
  'usage.tokens': 'Tokens {n} (reported by the provider)',
  'usage.noTokens': 'Token count not reported',
  'usage.warn': '{n} of {cap} AI calls used in this room.',
  'usage.raise': 'Raise limit to {n}',
  // PR-01 bot type
  'practice.kind': 'Bot type',
  'practice.kind.house': 'House bots',
  'practice.kind.ai': 'AI bots',
  'practice.kind.ai.uses': 'Uses {provider} · {model} with your key',
  'practice.kind.ai.noKey': 'Add an AI key',
  // A-01 / A-02 arena, H-01 arena card
  'home.arena.title': 'Watch bots play',
  'home.arena.body': 'Seat 2–6 bots and see every card and every thought.',
  'arena.title': 'Watch bots play',
  'arena.sub': 'No one sits down. You see every card and every thought as it happens.',
  'arena.count': 'Bots',
  'arena.aiNote': "AI bots use your key. Play pauses when this tab is hidden, so you aren't billed for hands you don't watch.",
  'arena.noKey': 'Add an AI key to seat GPT, Claude or Gemini.',
  'arena.cta': 'Start watching',
  'arena.badge': 'Bots only · every card visible',
  'arena.feed': 'Live thoughts',
  'arena.pausing': 'Pausing…',
  'arena.pausedAway': 'Paused while you were away',
  'arena.pausedAway.body': 'No new AI calls are made while this tab is hidden.',
  'arena.leave': 'Stop watching',
  'arena.denied': "The bots-only view isn't available in this room.", // alias of err.E-PROJ-ARENA-DENIED
  'arena.playYourself': 'Want to play? Start a practice game.',
  'arena.refilled': 'Refilled',
  'arena.seat': 'Seat {n}', // design-pre §11.1 (A-01 per-seat Select label, n from 1)
  // H-01 "Back to the table" (w5-r2-design-pre section 1.1)
  'home.stillSeated': "You're still seated at a table.",
  'home.backToTable': 'Back to the table',

  // ---- story 4-3: history, review, share, your data (ui-spec-watch-review V-01..SH-03, settings-landing S-02) ----
  // en singular pairs `<key>.one` (w5-r3-design-pre section 2): useT countKey picks one with Intl.PluralRules.
  'odds.vs.one': 'vs {n} random hand',
  'odds.sr.mc.one': 'about {v} percent, estimate, usually within {hw} point',
  'odds.estimate.tip.one': 'Estimated from {samples} random boards — usually within ±{hw} point.',
  'seat.sr.one': 'Seat {n}, {name}, {chips} chip{status}',
  'seat.sr.left.one': ', {s} second left',
  'calc.vs.one': 'vs {n} random hand',
  // H-01 RecentHandsStrip, V-01
  'home.recent': 'Recent hands',
  'home.seeAll': 'See all',
  'history.title': 'History',
  'history.local': 'Saved in this browser only.',
  'history.export': 'Export',
  'history.filter.all': 'All',
  'history.filter.practice': 'Practice',
  'history.filter.friend': 'Friends',
  'history.filter.arena': 'Bots only',
  'history.filter.shared': 'Shared with me',
  'history.filter.fav': 'Favorites',
  'history.empty.title': 'No hands yet',
  'history.empty.body': 'Hands you play are saved here, in this browser only.',
  'history.empty.cta': 'Practice a hand',
  'history.emptyFav.title': 'No favorite hands yet',
  'history.emptyFav.body': 'Star a hand in Review to keep it here.',
  'history.emptyFav.cta': 'Show all hands',
  'history.emptyFilter.practice': 'No practice hands yet',
  'history.emptyFilter.friend': 'No hands with friends yet',
  'history.emptyFilter.arena': 'No bots-only hands yet',
  'history.emptyFilter.shared': 'No shared hands yet',
  'history.fav.add': 'Add to favorites',
  'history.fav.remove': 'Remove from favorites',
  'history.bots': 'Bots', // w5-r3-design-pre §12.1 ① (components.md 8 HandListItem "Bots" mark)
  'status.loadMore': 'Loading more…',
  // V-02
  'review.back': 'Back to history',
  'review.header': 'Hand #{no} · {mode} · {date}',
  'review.header.noNo': '{mode} · {date}',
  'review.share': 'Share',
  'replay.prevStreet': 'Previous street',
  'replay.prev': 'Previous action',
  'replay.play': 'Play',
  'replay.pause': 'Pause',
  'replay.next': 'Next action',
  'replay.nextStreet': 'Next street',
  'replay.progress': 'Action {i} of {n}',
  'replay.timeline': 'All actions', // w5-r3-design-pre §12.1 ② (ActionTimeline folded title, fixed)
  'review.decision': 'Your decision: {action} on the {street}',
  'review.noDecision': "You didn't act in this hand.",
  'review.notFound': "This hand isn't in this browser's history.",
  'calc.spr.pre': 'Not shown before the flop',
  'verdict.ok': 'Mathematically worth calling',
  'verdict.short': 'Mathematically short',
  'verdict.none': 'No verdict on bets or raises', // w5-r4-design-pre §3.6
  'calc.how': 'How is this calculated?',
  'calc.how.body':
    'Win chance: your cards against {n} random hands — counted over every remaining board, or estimated from a large random sample of boards (estimates are marked ≈ and "Estimate" with their margin of error). Pot odds: the pot before your call : your call. Needed to call: call ÷ (pot + call). SPR: effective stack ÷ pot at the flop.',
  'calc.how.body.one':
    'Win chance: your cards against {n} random hand — counted over every remaining board, or estimated from a large random sample of boards (estimates are marked ≈ and "Estimate" with their margin of error). Pot odds: the pot before your call : your call. Needed to call: call ÷ (pot + call). SPR: effective stack ÷ pot at the flop.',
  'coach.cta': 'Explain with {provider}',
  'coach.noKey': 'Add an AI key to get explanations.',
  'coach.fail': "Couldn't get an explanation from {provider}. The numbers above aren't affected.",
  'coach.retry': 'Try again',
  'coach.capped': 'This hand is long, so the explanation covers only the first {n} decisions.', // w5-r3-design-pre §12.4 ({n} is never 1)
  // SH-01
  'share.title': 'Share this hand',
  'share.includes': 'In the link',
  'share.inc.cards': 'Your cards',
  'share.inc.actions': 'The board and every action',
  'share.inc.bots': "Bots' cards, thoughts and chat ({n} bots)",
  'share.inc.bots.one': "The bot's cards, thoughts and chat ({n} bot)",
  'share.quoteNote': 'Bot thoughts and chat can quote what people wrote at the table. Check them below before you share.',
  'share.excludes': 'Left out',
  'share.exc.names': "Other players' names — shown as Player A, B… ({n})",
  'share.exc.you': "Your nickname — you're “Hero”",
  'share.exc.hidden': "Anyone's hidden cards",
  'share.exc.chat': 'Chat between people',
  'share.where': 'The hand lives inside the link — nothing is uploaded.',
  'share.trimmed': 'Some long thoughts were shortened to fit in one link.',
  'share.trimmedChat': 'Some bot chat was left out to fit in one link.',
  'share.err.unsupported': "This browser can't make share links. Update it, or try another browser.",
  'share.copy': 'Copy link',
  'share.native': 'Share…',
  'share.notSaved': "This hand wasn't saved, so it can't be shared.",
  // SH-02, SH-03 (titles are the canonical err.E-SHR-* strings)
  'replay.badge': 'Shared hand · seen by Hero',
  'replay.decision': "Hero's decision: {action} on the {street}",
  'replay.noDecision': "Hero didn't act in this hand.", // w5-r4-design-pre §3.6
  'replay.end.friends': 'Play with friends',
  'replay.end.practice': 'Practice',
  'replay.end.verdict': 'Get an AI verdict',
  'replay.end.save': 'Save to my history',
  'replay.end.saved': 'Saved to your history',
  'linkErr.corrupt.body':
    "Part of it may have been cut off when it was copied or sent, or it isn't a Checky Poker hand link. Ask for the link again.",
  'linkErr.newer.body': 'Reload the page to update Checky Poker, then open the link again.',
  'linkErr.unsupported.body':
    "It's missing a feature Checky Poker needs to read the link. Update your browser, or open the link in another one.",
  // S-02 (import errors are the canonical err.E-STO-IMPORT-* strings)
  'data.title': 'Your data',
  'data.intro': 'Saved in this browser only. Export to keep a copy or move to another browser.',
  'data.export': 'Export my data',
  'data.export.sub': 'One file with your profile, settings and hand history. AI keys are never included.',
  'data.export.skipped': "{n} damaged hands were left out of the file. They're still in this browser's history.", // w5-r3-design-pre §12.2
  'data.export.skipped.one': "{n} damaged hand was left out of the file. It's still in this browser's history.",
  'data.export.err': "Couldn't make the export file. Nothing was changed, and your data is still in this browser. Reload the page and try again.", // w5-r4-design-pre §3.2 (a failure without a storage code)
  'data.import': 'Import…',
  'data.import.withProfile': 'Also import profile and settings',
  'data.import.ok': 'Hands imported: {added}. Already in this browser and skipped: {skipped}.',
  'data.import.unchanged': 'Nothing was changed.',
  'data.import.progress': 'Checking {n} hands…',
  'data.import.progress.one': 'Checking {n} hand…',
  'data.import.progress.any': 'Checking your hands…',
  'data.wipe': 'Delete everything on this browser…',
  'wipe.title': 'Delete everything on this browser?',
  'wipe.items': 'Profile and nickname · Hand history · Settings · AI keys',
  'wipe.body':
    "This can't be undone. Every open Checky Poker tab starts over from the welcome notice: a room you're hosting closes, and you leave any room you've joined.", // w5-r4-design-pre §3.5
  'wipe.exportFirst': 'Export first',
  'wipe.cta': 'Delete everything',
  'wipe.err': "Some data couldn't be deleted. Close other Checky Poker tabs and try again.", // alias of err.E-STO-WIPE-FAILED (also shown for E-STO-BLOCKED, PH-20)

  // ---- landing (L-01 static page, ui-spec-settings-landing L-01; built into index.html by app/landing/pages.ts) ----
  // A ui-spec row "Q → A" is two keys here: `<key>.q` (the summary) and `<key>` (the answer), so the G-2 allow-listed
  // key land.faq.gambling still holds the disclosure sentence (scan-allow.json).
  'land.seo.title': 'Checky Poker — Free poker with friends and AI bots', // §D (ui-spec L-01 SEO <title>)
  'land.h1': 'Poker night with your friends — and GPT, Claude and Gemini at the table.',
  'land.sub': 'They trash-talk, they bluff, and after every hand they show you what they were thinking.',
  'land.cta.friends': 'Play with friends',
  'land.cta.practice': 'Practice',
  'land.meta': 'Free · No sign-up · Nothing to install',
  'land.age': 'Adults only: 18+, or the age of majority where you live if higher.', // w5-r4-design-pre §1.5
  'land.demo.caption': 'A real hand played by bots in Checky Poker.',
  'land.demo.play': 'Play demo',
  'land.demo.replay': 'Watch again',
  'land.demo.pause': 'Pause',
  'land.demo.alt': 'Poker table before the flop: four house bots, every card face up, and a pot of 150 from the blinds.', // w5-r4-design-pre §10.6 (the poster's scene; re-check it whenever the poster is captured again)
  'land.u1.title': 'Bots that talk — and tell',
  'land.u1.p1': 'They needle you in table chat while they play.',
  'land.u1.p2': 'After every hand they show their cards — even folded ones — and what they were thinking.',
  'land.u1.p3': 'Only the host needs an AI key. Everyone else just plays.',
  'land.u2.title': 'No servers. No limits. No paywall.',
  'land.u2.body':
    'Games run between your browsers, so there are no running costs to pass on to you. Your key, your model. The code is MIT — anyone can host it.',
  'land.u3.title': 'The numbers are calculated, not made up.',
  'land.u3.body':
    "Win chance and pot odds are computed, with or without a key. The AI only explains them — and sentences with numbers that don't match are removed.",
  'land.u3.alt': 'Review screen: win chance 87.4% (exact) against 1 random hand, pot odds 3.0 : 1, and 25.0% needed to call.', // fixed to the real capture public/landing/u3-en.webp (ui-spec L-01 U3 note; W2-R3 ja list)
  'land.how.title': 'How it works',
  'land.how.1': 'Open a room',
  'land.how.2': 'Send the link',
  'land.how.3': 'Seat a bot (optional)',
  'land.faq.title': 'Questions', // w5-r4-design-pre §10.2 (the FAQ band's h2)
  'land.faq.gambling.q': 'Is this gambling?',
  'land.faq.gambling': "No. Chips are play money with no cash value and can't be bought or cashed out.",
  'land.faq.keys.q': 'Do my friends need accounts or AI keys?',
  'land.faq.keys': 'No. Nobody signs up, and only the host needs a key to add AI bots.',
  'land.faq.fair.q': 'Is it fair?',
  'land.faq.fair': 'The people you play against never receive your cards. If the host lets people who only watch see them, the table says so. Play with people you trust.',
  'land.faq.data.q': 'Where is my data?',
  'land.faq.data': 'In your browser only. Export it any time.',
  'land.footer.disclosure':
    "Chips are play money with no cash value and can't be bought, sold or exchanged. This is not gambling. For adults 18+, or the age of majority where you live if that is higher.", // w5-r4-design-pre §1.5
  'land.footer.github': 'Source on GitHub (MIT)',

  // ---- legal links and contact (w5-r4-design-pre §1.0, §1.6) — the app screens and the static pages share these --
  // {email} is filled with a mailto link by the caller; the line is not drawn while OPERATOR_CONTACT.email is null.
  'legal.link.terms': 'Terms of use',
  'legal.link.privacy': 'Privacy notice',
  'legal.link.licenses': 'Third-party licenses',
  'legal.newTab': '(opens in a new tab)',
  'legal.chatRules':
    "Chat rules: no harassment, threats, hate, sexual content or other people's personal information. Links in chat can't be clicked.",
  'legal.contact.email': 'For questions, and to report abuse, illegal content or a security problem, email {email}.',

  // ---- play comfort (2026-12-27: turn alert, deal now, pre-actions, hand ranks) ----
  'qr.scan': 'Scan to join',
  'review.header.short': 'Hand #{no} · {mode}',
  'result.details': 'Result details',
  'comfort.turnTitle': 'Your turn · {title}',
  'comfort.dealNow': 'Deal now',
  'comfort.skip': 'Skip to the end',
  'pre.group': 'Before my turn',
  'pre.check': 'Check',
  'pre.call': 'Call {n}',
  'comfort.foldFree.title': 'You can check for free',
  'comfort.foldFree.body': 'Checking costs nothing here and keeps your cards in the hand.',
  'comfort.foldFree.check': 'Check',
  'comfort.foldFree.fold': 'Fold anyway',
  'menu.sheetTitle': 'Table menu',
  'ranks.open': 'Hand ranks',
  'ranks.title': 'Hand ranks',
  'ranks.intro': 'Best first. Your best five of seven cards count.',
  'ranks.sf': 'Straight flush',
  'ranks.sf.line': 'Five in a row, all one suit.',
  'ranks.quads': 'Four of a kind',
  'ranks.quads.line': 'Four cards of the same rank.',
  'ranks.fh': 'Full house',
  'ranks.fh.line': 'Three of one rank and two of another.',
  'ranks.flush': 'Flush',
  'ranks.flush.line': 'Five cards of one suit.',
  'ranks.straight': 'Straight',
  'ranks.straight.line': 'Five in a row, any suits.',
  'ranks.trips': 'Three of a kind',
  'ranks.trips.line': 'Three cards of the same rank.',
  'ranks.twoPair': 'Two pair',
  'ranks.twoPair.line': 'Two different pairs.',
  'ranks.pair': 'Pair',
  'ranks.pair.line': 'Two cards of the same rank.',
  'ranks.high': 'High card',
  'ranks.high.line': 'None of the above; the highest card counts.',
  // ---- seats and watching (2026-12-27: take a seat, watchers, big screen) ----
  'seat.sitHere': 'Sit here',
  'seat.waitingBB': 'Waiting for the big blind',
  'seat.waitingBB.short': 'Waiting BB',
  'watch.line': "You're watching. Tap an empty seat to sit down.",
  'watch.lineClosed': "You're watching.",
  'sit.title': 'How do you want to join?',
  'sit.now': 'Play from the next hand',
  'sit.nextBB': 'Wait for my big blind',
  'sit.refused': "That seat can't be taken right now.",
  'watch.standUp': 'Stand up and watch',
  'watch.standUpTitle': 'Stand up now?',
  'watch.standUpBody': 'Your hand will be folded. You keep watching the table.',
  'watch.standUpTournament': 'Standing up ends your tournament.',
  'watch.stay': 'Stay seated',
  'watch.count': '{n} watching',
  'watch.listTitle': 'Watching',
  'watch.cardsLive': 'People watching can see all cards',
  'watch.cardsAfter': 'People watching can see all cards after each hand',
  'watch.hostTag': 'host',
  'watch.you': 'you',
  'watch.none': 'Nobody is watching.',
  'big.toggle': 'Big screen',
  'big.exit': 'Leave big screen',
  'big.fullscreen': 'Full screen',
  'big.code': 'Room code',
  // ---- modes (2026-12-27: tournament, show cards, reactions, host handover) ----
  'handover.menu': "Make someone else the host",
  'handover.title': "Make someone else the host",
  'handover.nobody': "Nobody else on a seat is connected right now.",
  'handover.after': "Then",
  'handover.stay': "Stay as a player",
  'handover.leave': "Hand over and leave",
  'handover.afterHand': "{name} takes the room when this hand ends.",
  'handover.moving': "Moving the room to {name}…",
  'handover.refused': "The room could not be handed over. Try again.",
  'handover.cta': "Hand over",
  'handover.instead': "Hand over instead",
  'handover.toast.host': "You run this room now.",
  'handover.toast.guest': "The room moved to a new host. Taking your seat back…",
  'handover.toast.left': "You handed the room over.",
  'create.game': "Game",
  'create.game.normal': "Normal",
  'create.game.tournament': "Tournament",
  'create.game.help': "The blinds go up over time, nobody adds chips, and the last player with chips is first.",
  'create.levelMinutes': "Minutes per blind level",
  'create.levelMinutes.opt': "{m} min",
  'create.levelMinutes.opt.sr': "{m} minutes",
  'create.spectator': "People watching see the cards",
  'create.spectator.live': "Live",
  'create.spectator.after': "After each hand",
  'create.spectator.hidden': "Never",
  'create.bigScreen': "Open on a big screen",
  'create.bigScreen.help': "This device only watches and takes no seat.",
  'tourney.label': "Tournament",
  'tourney.level': "Level {n}",
  'tourney.blinds': "Blinds {sb}/{bb}",
  'tourney.next': "Next {sb}/{bb}",
  'tourney.clock': "Next level in {time}",
  'tourney.lastLevel': "Last level",
  'tourney.out': "You finished {place} of {n}. You are watching now.",
  'tourney.final.title': "Final ranking",
  'tourney.final.again': "Play again",
  'tourney.final.close': "Close",
  'show.cta': "Show my cards",
  'react.open': "Send a reaction",
  'react.said': "{name}: {label}",
  'react.thumbs_up': "Thumbs up",
  'react.clap': "Clapping",
  'react.laugh': "Laughing",
  'react.wow': "Wow",
  'react.sad': "Sad",
  'react.fire': "On fire",
  'react.think': "Thinking",
  'react.party': "Party",
  // ---- home screen app (H-01 install row, H-02 how to add, T-05 full screen) ----
  'install.title': "Install Checky Poker",
  'install.body': "Opens full screen from your home screen, like an app.",
  'install.cta': "Install",
  'install.howTo': "How to add",
  'install.ios.title': "Add to Home Screen",
  'install.ios.intro': "On iPhone and iPad, Checky Poker opens full screen once you add it to your Home Screen.",
  'install.ios.step1': "Tap Share. If you don't see it, tap ⋯ (More) first.",
  'install.ios.step2': "Choose “Add to Home Screen”, then tap Add.",
  'install.ios.step3': "Open Checky Poker from your Home Screen.",
  'install.ios.safari': "This works in Safari. If you opened the link inside a messaging app, open it in Safari first.",
  'install.menuIos': "Full screen (add to Home Screen)",
};

export type MessageKey = keyof typeof en;
