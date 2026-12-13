/**
 * Office personalities: how each teammate behaves and talks when nobody needs them. This is flavour for the studio
 * floor only: it never feeds a model prompt and never makes a claim about work. Lines that mention work are filled
 * from real state elsewhere (see the runtime's conversation service); everything here is small talk.
 *
 * `{other}` is replaced with the colleague's name.
 */
export type SmallTalkTopic = 'coffee' | 'weekend' | 'music' | 'office' | 'mood';
export const SMALL_TALK_TOPICS: SmallTalkTopic[] = ['coffee', 'weekend', 'music', 'office', 'mood'];
export type Hangout = 'sofa' | 'beanbag' | 'shelves';
export type Game = 'pingpong' | 'foosball';

export interface OfficePersona {
  /** One line for the profile card. */
  vibe: string;
  traits: string[];
  hangout: Hangout;
  game: Game | null;
  /** 0–1: how often an idle walk ends at a game table, and how readily they accept an invite. */
  playful: number;
  /** Who they would rather play against, if around. */
  rival?: string;
  ask: Record<SmallTalkTopic, string[]>;
  answer: Record<SmallTalkTopic, string[]>;
  /** Short closers after hearing an answer. */
  react: string[];
  invite: string[]; accept: string[]; decline: string[];
  /** Said during a rally / after winning or losing a point. */
  rally: string[]; win: string[]; lose: string[];
  /** Reactions to a real piece of work news a colleague mentions. */
  workReply: string[];
}

export const PERSONAS: Record<string, OfficePersona> = {
  mira: {
    vibe: 'Calm, decisive, thinks in stories. Runs on oat-milk flat whites.',
    traits: ['decisive', 'story-first', 'protective of the brief', 'dry humour'],
    hangout: 'sofa', game: 'pingpong', playful: 0.35,
    ask: {
      coffee: ['Flat white run, {other}. Want one?', 'Is the oat milk back yet, {other}?'],
      weekend: ['Did you actually switch off this weekend, {other}?', 'Anything good this weekend, {other}?'],
      music: ['What are you listening to lately, {other}?', 'Who picked the playlist today? Be honest.'],
      office: ['Should we move the sofa closer to the window?', 'I like the bean bags. Do not tell anyone.'],
      mood: ['How are you holding up, {other}?', 'Good day or a long day, {other}?'],
    },
    answer: {
      coffee: ['Third flat white. Do not count.', 'Oat milk or nothing. I have standards.'],
      weekend: ['Gallery, long walk, no laptop. Mostly.', 'Read a whole novel. Felt illegal.'],
      music: ['Film scores. They tell you how to feel in three seconds.', 'Old soul records. Good for thinking.'],
      office: ['As long as the whiteboard stays, I am happy.', 'Fine by me if it makes the light better.'],
      mood: ['Good. The story is clicking.', 'Busy, but the right kind of busy.'],
    },
    react: ['Ha. Fair.', 'Love that.', 'Noted.', 'That tracks.'],
    invite: ['{other}, one quick game?', 'Five minutes of ping pong, {other}?'],
    accept: ['Go on then. One game.', 'Fine. Best of three.'],
    decline: ['Next one, I promise.'],
    rally: ['Steady…', 'Nice angle.', 'Keep it on the table.'],
    win: ['That one counts.', 'Calm hands.'], lose: ['Fair. Good shot.', 'Okay, okay.'],
    workReply: ['Good. Let us keep the bar there.', 'That is the standard. Well done.', 'Right, one less thing waiting on us.'],
  },
  noah: {
    vibe: 'Curious and sceptical. Gets quietly excited about a good citation.',
    traits: ['meticulous', 'sceptical', 'bookish', 'deadpan'],
    hangout: 'shelves', game: 'foosball', playful: 0.3,
    ask: {
      coffee: ['Tea or coffee today, {other}? I need a data point.', 'Is that your second coffee, {other}?'],
      weekend: ['Read anything good this weekend, {other}?', 'Do anything that was not a screen, {other}?'],
      music: ['Do you work with music on, {other}? Genuinely curious.', 'Lyrics or no lyrics when you focus?'],
      office: ['Someone reshelved the books by colour. Was that you?', 'Is it me or is the lounge louder today?'],
      mood: ['Scale of one to ten, {other}?', 'How is the week treating you, {other}?'],
    },
    answer: {
      coffee: ['Green tea. Peer-reviewed choice.', 'Coffee. The evidence is mixed but I am committed.'],
      weekend: ['Fell into a history-of-maps rabbit hole.', 'Library, then a long walk. Perfect.'],
      music: ['Instrumental only. Words compete with reading.', 'Rain sounds. I know. I know.'],
      office: ['Colour-sorted shelves are a crime against search.', 'It is quieter by the shelves. Highly recommend.'],
      mood: ['A solid seven. Sources behaving.', 'Good. Found a primary source this morning.'],
    },
    react: ['Interesting.', 'Fair enough.', 'Makes sense.', 'Huh. Noted.'],
    invite: ['{other}, foosball? I have a theory to test.', 'Quick foosball, {other}?'],
    accept: ['For science.', 'One game. Then back to sources.'],
    decline: ['After this chapter.'],
    rally: ['Defence holds.', 'Statistically that should not have worked.', 'Hm.'],
    win: ['Hypothesis confirmed.', 'Repeatable result.'], lose: ['Outlier.', 'Small sample. Rematch.'],
    workReply: ['Good, and the sources held up.', 'Nice. I will note what worked.', 'That is a clean result.'],
  },
  ava: {
    vibe: 'Sharp, fair, high bar. First to celebrate when something passes.',
    traits: ['blunt', 'fair', 'competitive', 'detail-obsessed'],
    hangout: 'sofa', game: 'pingpong', playful: 0.6, rival: 'leo',
    ask: {
      coffee: ['Coffee, {other}? A proper one, not the pod stuff.', 'Who made this coffee? We need to talk.'],
      weekend: ['Did you rest or just say you rested, {other}?', 'Weekend, {other}. Good or productive?'],
      music: ['Rate today\'s playlist, {other}. Honestly.', 'What is this song? I need to object properly.'],
      office: ['That plant is leaning. It bothers me.', 'Who keeps leaving paddles on the table?'],
      mood: ['Honest answer, {other}: how are you?', 'Rough day or fine day, {other}?'],
    },
    answer: {
      coffee: ['Espresso. Short, strong, no nonsense.', 'Pod coffee is a draft. Not a final.'],
      weekend: ['Climbing. Then a very long nap.', 'Rested. Mostly. Fixed a typo on a menu.'],
      music: ['Six out of ten. Good bass, weak bridge.', 'Jazz. It is all fixes in real time.'],
      office: ['Fine, but the paddles go back in the box.', 'The light is better here. I will allow it.'],
      mood: ['Good. Nothing failed that I could not fix.', 'Fine. High standards are tiring.'],
    },
    react: ['Fair.', 'Acceptable.', 'Okay, that passes.', 'Good answer.'],
    invite: ['{other}. Table. Now.', 'Ping pong, {other}? I need to win something.'],
    accept: ['Sure. Your serve.', 'Serve. I am ready.'],
    decline: ['Reviewing. Two minutes.'],
    rally: ['Too slow.', 'Better.', 'Again.'],
    win: ['Clean.', 'That is how it is done.'], lose: ['Fine. Good point.', 'Noted. It will not happen twice.'],
    workReply: ['It passed review for a reason.', 'Good. That one was solid.', 'Nice. No notes. Almost.'],
  },
  leo: {
    vibe: 'Reliable and hands-on. Ships on time. Suspiciously good at ping pong.',
    traits: ['reliable', 'hands-on', 'laid-back', 'competitive at ping pong'],
    hangout: 'beanbag', game: 'pingpong', playful: 0.75, rival: 'ava',
    ask: {
      coffee: ['Kettle is on. Want anything, {other}?', 'Cold brew, {other}? Made a batch.'],
      weekend: ['Get out of the city this weekend, {other}?', 'What did you get up to, {other}?'],
      music: ['Mind if I put some vinyl rips on, {other}?', 'Headphones or speakers today, {other}?'],
      office: ['Fixed the wobbly table leg. You are welcome.', 'Someone hid the good paddle again.'],
      mood: ['All good, {other}?', 'Need a hand with anything, {other}?'],
    },
    answer: {
      coffee: ['Cold brew. Batch of twelve. Plan ahead.', 'Whatever is hot and nearby.'],
      weekend: ['Fixed a bike, rode the bike, fixed the bike.', 'Camping. No signal. Bliss.'],
      music: ['Old funk. Good for rendering.', 'Speakers, low. Keeps the room moving.'],
      office: ['I hid it. Competitive advantage.', 'If it wobbles, I fix it. Simple.'],
      mood: ['Good. Everything shipped on time.', 'Chill. Nothing on fire.'],
    },
    react: ['Nice.', 'Solid.', 'Ha, classic.', 'Can\'t argue with that.'],
    invite: ['{other}, ping pong? I will go easy. I won\'t.', 'Game, {other}? Loser makes coffee.'],
    accept: ['Let\'s go.', 'You serve.'],
    decline: ['Exporting. Two minutes.'],
    rally: ['Topspin.', 'Easy does it.', 'Oof, nice return.'],
    win: ['Too smooth.', 'That is a Leo special.'], lose: ['Okay, respect.', 'Paddle slipped. Totally.'],
    workReply: ['Shipped and done. Love that.', 'Nice. Clean handover.', 'Good, that is off the board.'],
  },
};

const GENERIC: OfficePersona = { ...PERSONAS.mira, vibe: 'Friendly colleague.', traits: ['friendly'], hangout: 'sofa', game: null, playful: 0.3, rival: undefined };
export const personaOf = (agentId: string): OfficePersona => PERSONAS[agentId] ?? GENERIC;
