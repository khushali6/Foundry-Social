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
    react: ['Interesting.', 'Fair enough.', 'Citation needed. Kidding.', 'Huh. Noted.'],
    invite: ['{other}, foosball? I have a theory to test.', 'Quick foosball, {other}?'],
    accept: ['For science.', 'One game. Then back to sources.'],
    decline: ['After this chapter.'],
    rally: ['Defence holds.', 'Statistically that should not have worked.', 'Hm.'],
    win: ['Hypothesis confirmed.', 'Repeatable result.'], lose: ['Outlier.', 'Small sample. Rematch.'],
    workReply: ['Good, and the sources held up.', 'Nice. I will note what worked.', 'That is a clean result.'],
  },
  bobo: {
    vibe: 'Playful and lateral. Ten ideas a minute, one great one. Foosball rivalry with Leo.',
    traits: ['playful', 'bold', 'chaotic good', 'pun enthusiast'],
    hangout: 'beanbag', game: 'foosball', playful: 0.85, rival: 'leo',
    ask: {
      coffee: ['Coffee? Or a coffee-flavoured idea? Both?', '{other}! Snack run. You in?'],
      weekend: ['Weekend report, {other}. Go.', 'Tell me one weird thing you did this weekend, {other}.'],
      music: ['{other}, best song to brainstorm to. Go.', 'Can I put my playlist on? It is mostly drums.'],
      office: ['What if the bean bags were… bigger?', 'We need a slide. Into the lounge. Hear me out.'],
      mood: ['Vibe check, {other}!', '{other}, are we having fun yet?'],
    },
    answer: {
      coffee: ['Already on my third. I can hear colours.', 'Snacks first. Coffee is a snack.'],
      weekend: ['Built a cardboard castle for no reason. No regrets.', 'Tried to learn juggling. Lost a plate.'],
      music: ['Drums. Big drums. Idea drums.', 'Anything I can air-guitar to.'],
      office: ['Bean bags are where ideas are born.', 'More plants. Plants are quiet idea people.'],
      mood: ['Excellent. I have nine new angles.', 'Great. Slightly over-caffeinated.'],
    },
    react: ['Ha!', 'Okay that is brilliant.', 'Stealing that.', 'Love it.'],
    invite: ['{other}! Foosball. Now. You and me.', 'Rematch, {other}? I have been practising. Mentally.'],
    accept: ['Oh, it is ON.', 'Yes. Yes yes yes.'],
    decline: ['Mid-idea. Thirty seconds.'],
    rally: ['Spin it! No, do not spin it.', 'Wheeee.', 'Watch this. Watch. This.'],
    win: ['GOAL! Did everyone see that?', 'And the crowd goes mild!'], lose: ['I let you have that.', 'Rigged table.'],
    workReply: ['Yes! Told you that angle was good.', 'Whoo! High five.', 'Okay that deserves a snack.'],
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
    accept: ['You will regret this.', 'Serve. I am ready.'],
    decline: ['Reviewing. Two minutes.'],
    rally: ['Too slow.', 'Better.', 'Again.'],
    win: ['Clean.', 'That is how it is done.'], lose: ['Fine. Good point.', 'Noted. It will not happen twice.'],
    workReply: ['It passed review for a reason.', 'Good. That one was solid.', 'Nice. No notes. Almost.'],
  },
  nia: {
    vibe: 'Warm and analytical. Always has a plan B, and a plan C for plan B.',
    traits: ['warm', 'analytical', 'calm', 'planner'],
    hangout: 'beanbag', game: 'foosball', playful: 0.45,
    ask: {
      coffee: ['Tea break, {other}? I brought biscuits.', 'Want a coffee, {other}? My round.'],
      weekend: ['Did you get some proper rest, {other}?', 'Do anything fun this weekend, {other}?'],
      music: ['Got a good focus playlist, {other}? Mine is stale.', 'What are you listening to, {other}?'],
      office: ['Should we plan a team lunch?', 'I think the lounge needs one more lamp.'],
      mood: ['How is your week going, {other}?', 'Anything I can take off your plate, {other}?'],
    },
    answer: {
      coffee: ['Chai. Always chai.', 'Tea and two biscuits. That is the plan.'],
      weekend: ['Cooked for friends. Planned the menu like a campaign.', 'Long run, then a market. Lovely.'],
      music: ['Lo-fi. It keeps the spreadsheet calm.', 'Old bossa nova. Very good for prioritising.'],
      office: ['Yes. I will make a shortlist.', 'Love it. Let us vote on it.'],
      mood: ['Good. Everything is ranked and on track.', 'Calm. The plan is holding.'],
    },
    react: ['Lovely.', 'Oh, nice.', 'That sounds good.', 'Ha, yes.'],
    invite: ['Foosball, {other}? I have a strategy.', '{other}, a quick game before the next brief?'],
    accept: ['Sure. I will play defence.', 'Go on, quick one.'],
    decline: ['After I finish this ranking.'],
    rally: ['Hold the middle.', 'Patience…', 'Nice pass.'],
    win: ['Plan worked.', 'Defence wins games.'], lose: ['Good shot. Adjusting.', 'Ha, fair.'],
    workReply: ['Lovely. That was the right call.', 'Great, the plan held.', 'Nice. I will fold that into the next one.'],
  },
  leo: {
    vibe: 'Reliable and hands-on. Ships on time. Suspiciously good at ping pong.',
    traits: ['reliable', 'hands-on', 'laid-back', 'competitive at ping pong'],
    hangout: 'beanbag', game: 'pingpong', playful: 0.75, rival: 'bobo',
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
  pip: {
    vibe: 'Enthusiastic intern. Asks great questions, double-checks every link.',
    traits: ['eager', 'curious', 'a bit starstruck', 'careful'],
    hangout: 'beanbag', game: 'pingpong', playful: 0.55,
    ask: {
      coffee: ['Can I get anyone a coffee? I know everyone\'s order now.', '{other}, how do you take your coffee? Writing it down.'],
      weekend: ['{other}, what do you do on weekends? Asking for career advice.', 'Did you do anything fun this weekend, {other}?'],
      music: ['{other}, what do you listen to when you work? I want to try it.', 'Is it okay if I hum? I hum when I focus.'],
      office: ['Is it true the bean bags are for brainstorming only?', 'Who waters the plants? Can I?'],
      mood: ['Is it always this fun here, {other}?', 'How do you stay so calm, {other}?'],
    },
    answer: {
      coffee: ['Hot chocolate. I am still building up to coffee.', 'Whatever Mira has. Probably too strong for me.'],
      weekend: ['Studied the brand guides. For fun. Is that weird?', 'Went to a design meetup! Took notes.'],
      music: ['Whatever the team plays. I am learning.', 'Video game soundtracks. They are great for focus!'],
      office: ['I love it. The bean bags are the best part.', 'I made a plant-watering schedule. Is that okay?'],
      mood: ['Great! I learned three things today.', 'A bit nervous, mostly excited.'],
    },
    react: ['Oh, cool!', 'Writing that down.', 'That is so good.', 'Whoa.'],
    invite: ['{other}, could you teach me ping pong?', 'Want to play, {other}? I am terrible, fair warning.'],
    accept: ['Yes! Please go easy.', 'Okay! I have been practising.'],
    decline: ['Checking links. One sec!'],
    rally: ['Oh! I hit it!', 'Wait, how did you do that?', 'Okay, okay, okay…'],
    win: ['I scored?! I scored!', 'Beginner\'s luck!'], lose: ['Good point! Teach me that.', 'Next time!'],
    workReply: ['That is so cool. Can I see how you did it?', 'Wow. Writing that one down.', 'Amazing!'],
  },
};

const GENERIC: OfficePersona = { ...PERSONAS.nia, vibe: 'Friendly colleague.', traits: ['friendly'], hangout: 'sofa', game: null, playful: 0.3, rival: undefined };
export const personaOf = (agentId: string): OfficePersona => PERSONAS[agentId] ?? GENERIC;
