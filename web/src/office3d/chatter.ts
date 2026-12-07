// Little lines the office says now and then. Purely decorative: never mistaken for real messages
// (they are styled apart and vanish after a few seconds).

import type { Talker } from "./engine.ts";
import { lang } from "../i18n.ts";

const CHIEF = [
  "Qui a laissé un test rouge sur la ligne 3 ?",
  "Réunion à 15 h. Non, je plaisante.",
  "Je délègue, donc je suis.",
  "Encore une MR ? On n'arrête pas le progrès.",
  "J'ai un plan. Il a douze étapes.",
  "Café pour tout le monde !",
  "Le backlog ne va pas se vider tout seul.",
  "Quelqu'un a vu mon feutre rouge ?",
  "Tout est sous contrôle. Presque.",
  "Je relis, je relance, je relis.",
];

const WORKING = [
  "Ça compile… je crois.",
  "Encore un petit refactor et j'arrête.",
  "Qui a écrit ce code ? Ah, c'est moi.",
  "Les tests passent ! Enfin, presque.",
  "git blame ne ment jamais.",
  "Je suis à deux lignes de la gloire.",
  "J'ai trouvé un bug. Il était mignon.",
  "Ça marche sur ma machine.",
  "Lint vert, cœur léger.",
  "Un dernier console.log et je nettoie.",
  "Promis, c'est le dernier commit.",
];

const IDLE = [
  "Pause café bien méritée ☕",
  "Quelqu'un a vu ma tasse ?",
  "Je réfléchis. Si si.",
  "Les plantes ont soif, moi aussi.",
  "J'attends le prochain ticket…",
  "On se fait un baby-foot ?",
  "Il fait bon dehors aujourd'hui.",
  "Je médite sur les race conditions.",
  "Encore un croissant et j'y retourne.",
  "Le jet d'eau, c'est hypnotisant.",
];

const BLOCKED = ["Psst, j'ai une question…", "J'attends un feu vert.", "Quelqu'un peut valider ?"];

const INTERN = [
  "C'est mon premier jour !",
  "On m'a dit de lire tout le dépôt…",
  "Je cherche le fichier… trouvé !",
  "Je fais mon rapport, promis.",
  "Il est où le café, au sous-sol ?",
  "grep, grep, grep…",
  "Je reviens avec des réponses.",
  "Stagiaire un jour, orchestrateur toujours.",
];

const HOST = [
  "Bienvenue chez TheBidouille !",
  "Badge ? Non ? Bon, ça ira pour cette fois.",
  "Le café est au fond à gauche. Le bug aussi.",
  "Ici, même les stagiaires ont des stagiaires.",
  "Bonjour ! Vous venez pour le ticket ou pour les croissants ?",
  "Pensez à signer le registre… ou le commit.",
  "La Traverse est encore en avance aujourd'hui.",
  "Un agent entre dans un bar. Il demande un refactor.",
  "Pourquoi les devs aiment la nuit ? Moins de bugs à la lumière.",
  "J'ai rangé l'accueil. J'ai fait un git clean, quoi.",
  "Ascenseur en panne, escalier en CI.",
  "On ne court pas dans le hall ! Sauf pour un hotfix.",
];

const NIGHT = ["Encore une nuit blanche…", "Qui éteint en partant ?", "Les étoiles compilent aussi.", "Dernier café de la soirée."];

// English: same tone, not word for word.
const CHIEF_EN = [
  "Who left a red test on line 3?",
  "Meeting at 3 pm. Just kidding.",
  "I delegate, therefore I am.",
  "Another PR? You can't stop progress.",
  "I have a plan. It has twelve steps.",
  "Coffee for everyone!",
  "The backlog won't empty itself.",
  "Has anyone seen my red marker?",
  "Everything is under control. Almost.",
  "I review, I nudge, I review again.",
];
const WORKING_EN = [
  "It compiles… I think.",
  "One more little refactor and I'll stop.",
  "Who wrote this code? Oh, it was me.",
  "Tests pass! Well, almost.",
  "git blame never lies.",
  "Two lines away from glory.",
  "I found a bug. It was cute.",
  "Works on my machine.",
  "Green lint, light heart.",
  "One last console.log and I'll clean up.",
  "I promise, this is the last commit.",
];
const IDLE_EN = [
  "A well-earned coffee break ☕",
  "Has anyone seen my mug?",
  "I'm thinking. Really, I am.",
  "The plants are thirsty, and so am I.",
  "Waiting for the next ticket…",
  "Foosball, anyone?",
  "Lovely weather out there today.",
  "Meditating on race conditions.",
  "One more croissant and I'll get back to it.",
  "That fountain is hypnotic.",
];
const BLOCKED_EN = ["Psst, I have a question…", "Waiting for a green light.", "Can someone sign off on this?"];
const INTERN_EN = [
  "It's my first day!",
  "They told me to read the whole repo…",
  "Looking for the file… found it!",
  "I'm writing my report, promise.",
  "Where's the coffee? In the basement?",
  "grep, grep, grep…",
  "I'll be back with answers.",
  "Once an intern, always an orchestrator.",
];
const HOST_EN = [
  "Welcome to TheBidouille!",
  "Badge? No? Fine, just this once.",
  "Coffee's at the back on the left. So is the bug.",
  "Around here, even the interns have interns.",
  "Hello! Are you here for the ticket or for the croissants?",
  "Don't forget to sign the register… or the commit.",
  "The Traverse is running early again today.",
  "An agent walks into a bar. Orders a refactor.",
  "Why do devs prefer dark mode? Because light attracts bugs.",
  "I tidied up the lobby. Basically a git clean.",
  "The lift is broken. The stairs are stuck in CI.",
  "No running in the lobby! Unless it's a hotfix.",
];
const NIGHT_EN = ["Another all-nighter…", "Last one out turns off the lights?", "The stars are compiling too.", "Last coffee of the evening."];

/** The list in the current language. */
const inLang = (fr: string[], en: string[]) => (lang() === "en" ? en : fr);

const any = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;

export function pickLine(t: Talker, night: boolean): string {
  if (t.kind === "host") return any(inLang(HOST, HOST_EN));
  if (night && Math.random() < 0.35) return any(inLang(NIGHT, NIGHT_EN));
  if (t.kind === "intern") return any(inLang(INTERN, INTERN_EN));
  if (t.kind === "chief") return any(inLang(CHIEF, CHIEF_EN));
  if (t.status === "blocked") return any(inLang(BLOCKED, BLOCKED_EN));
  if (t.status === "working") return any(inLang(WORKING, WORKING_EN));
  return any(inLang(IDLE, IDLE_EN));
}

let jokeIndex = Math.floor(Math.random() * 100);
/** A different joke at each click on the receptionist. */
export function hostJoke(): string {
  const jokes = inLang(HOST, HOST_EN);
  return jokes[jokeIndex++ % jokes.length]!;
}

/** What the receptionist says when an intern leaves. */
export function goodbye(first: string): string {
  if (lang() === "en") return any([`Bye ${first}, and thanks for the report!`, `Done already, ${first}? Well done, see you next time!`, `${first} is off… badge, please!`, `Safe travels ${first}, mind the step at the Traverse.`]);
  return any([`Au revoir ${first}, et merci pour le rapport !`, `Déjà fini, ${first} ? Bravo, à la prochaine !`, `${first} s'en va… le badge, s'il vous plaît !`, `Bonne route ${first}, attention à la marche de la Traverse.`]);
}

/** What the receptionist says when an intern comes in. */
export function welcome(first: string): string {
  if (lang() === "en") return any([`Welcome, ${first}! The basement is down the stairs.`, `Hello ${first}! Visitor badge, big smile, and down to the basement.`, `Ah, ${first}! We were expecting you. Well, someone was.`, `${first}, welcome! Keep away from the coffee machine, it bites.`]);
  return any([`Bienvenue, ${first} ! Le sous-sol, c'est par l'escalier.`, `Bonjour ${first} ! Badge visiteur, sourire, et au sous-sol.`, `Ah, ${first} ! On vous attendait. Enfin, quelqu'un vous attendait.`, `${first}, bienvenue ! Évitez la machine à café, elle mord.`]);
}
