/**
 * Every line the game itself says: goals, notices, titles and the player's list, in English and French side by side.
 * src/sim/guide.ts shows the English until src/ui looks the same ids up here. Text only, no rules.
 */
export interface Line { readonly en: string; readonly fr: string }
export interface GoalText { readonly title: Line; readonly hint: Line }
export type Tongue = keyof Line;

const goal = (title: string, titre: string, hint: string, conseil: string): GoalText => ({ title: { en: title, fr: titre }, hint: { en: hint, fr: conseil } });

/** One goal at a time, by id, in the order of src/sim/guide.ts. The first eight are the first day, the next eight the way to diamond, the rest the lamps. */
export const GOAL_TEXT = {
  // The first day
  wood: goal("Get some wood", "Trouvez du bois", "Walk up to a tree and keep digging at its trunk: your bare hands are enough.", "Approchez d’un arbre et creusez son tronc sans relâcher : vos mains suffisent."),
  table: goal("Make a crafting table", "Fabriquez un établi", "Open your pack, turn a log into planks, fill the small grid with four planks, and set the table down.", "Ouvrez votre sac, changez une bûche en planches, remplissez la petite grille avec quatre planches, puis posez l’établi."),
  pickaxe: goal("Make a wooden pickaxe", "Fabriquez une pioche en bois", "Make sticks from two planks, then touch the table and lay three planks over two sticks.", "Faites des bâtons avec deux planches, puis touchez l’établi et posez trois planches au-dessus de deux bâtons."),
  stone: goal("Make a stone pickaxe", "Fabriquez une pioche en pierre", "Dig three blocks of stone with your wooden pickaxe. At the table, lay them over two sticks.", "Creusez trois blocs de pierre avec votre pioche en bois. À l’établi, posez-les au-dessus de deux bâtons."),
  torches: goal("Make torches", "Fabriquez des torches",
    "Look for black dots in the rock: that is coal. One coal over one stick makes four torches. No coal? A furnace burns logs to charcoal.",
    "Cherchez des points noirs dans la roche : c’est du charbon. Un charbon au-dessus d’un bâton donne quatre torches. Pas de charbon ? Le four en fait avec des bûches."),
  shelter: goal("Build a shelter before dark", "Bâtissez un abri avant la nuit",
    "Four walls and a roof, or a hole in a hill that you close behind you. With no gap left, nothing gets in.",
    "Quatre murs et un toit, ou un trou dans une colline que vous refermez. Sans ouverture, rien ne peut entrer."),
  bed: goal("Make a bed", "Fabriquez un lit", "Get three wool from sheep. At the table, lay them over three planks. Then set the bed down in your shelter.", "Prenez trois laines à des moutons. À l’établi, posez-les au-dessus de trois planches. Mettez ensuite le lit dans votre abri."),
  night: goal("See the morning", "Tenez jusqu’au matin", "Touch your bed when it is dark, and you wake up in the morning. No bed? Stay inside until the sun is up.", "Touchez votre lit quand il fait nuit, et vous voilà au matin. Pas de lit ? Restez à l’intérieur jusqu’au jour."),
  // Up to diamond
  furnace: goal("Build a furnace", "Construisez un four", "At the table, lay eight cobblestones in a ring and leave the middle empty. Set the furnace down.", "À l’établi, posez huit blocs de pierre brute en cercle et laissez le milieu vide. Posez ensuite le four."),
  meal: goal("Cook a meal", "Cuisinez un repas", "Put raw meat at the top of the furnace and coal or wood below. When you are full, your hearts come back.", "Mettez de la viande crue en haut du four, du charbon ou du bois en bas. Le ventre plein, vos cœurs reviennent."),
  iron: goal("Smelt an iron ingot", "Faites fondre un lingot de fer", "Look for rusty dots in the rock and dig them with a stone pickaxe. Then smelt the raw iron in your furnace.", "Cherchez des points couleur rouille dans la roche et creusez-les avec une pioche en pierre. Faites ensuite fondre le fer brut au four."),
  iron_pickaxe: goal("Make an iron pickaxe", "Fabriquez une pioche en fer", "Smelt three iron ingots and lay them over two sticks. It digs gold and diamond too.", "Faites fondre trois lingots de fer et posez-les au-dessus de deux bâtons. Elle creuse aussi l’or et le diamant."),
  armor: goal("Put on some armor", "Mettez une armure", "Make any piece from leather or iron at the table, then move it to its place beside your picture in the pack.", "Fabriquez une pièce en cuir ou en fer à l’établi, puis mettez-la à sa place, à côté de votre portrait dans le sac."),
  bow: goal("Make a bow and arrows", "Fabriquez un arc et des flèches",
    "Three sticks and three string make a bow: spiders leave string. Flint, a stick and a feather make four arrows. Flint falls out of gravel.",
    "Trois bâtons et trois ficelles font un arc : les araignées laissent de la ficelle. Un silex, un bâton et une plume font quatre flèches. Le silex tombe du gravier."),
  diamond: goal("Find a diamond", "Trouvez un diamant", "It lies deep, not far above the lava. Take torches, food and an iron pickaxe, and never dig straight down.", "Il est très profond, un peu au-dessus de la lave. Prenez des torches, à manger et une pioche en fer, et ne creusez jamais droit sous vos pieds."),
  diamond_pickaxe: goal("Make a diamond pickaxe", "Fabriquez une pioche en diamant", "Lay three diamonds over two sticks at the table. Nothing in the ground can stop you now.", "À l’établi, posez trois diamants au-dessus de deux bâtons. Plus rien sous terre ne vous arrête."),
  // The lamps
  spark: goal("Make a Wayspark", "Fabriquez une étincelle-guide",
    "Look in caves for crystals that glow like honey, and take four. At the table, lay them around one gold ingot.",
    "Cherchez dans les grottes des cristaux qui luisent comme du miel et prenez-en quatre. À l’établi, posez-les autour d’un lingot d’or."),
  first_lamp: goal("Light a Waylamp", "Allumez une lampe-guide",
    "Follow the marker to the old tower and put the Wayspark in its lamp. Then touch each of the four braziers and hold, until all of them burn at once.",
    "Suivez le repère jusqu’à la vieille tour et mettez l’étincelle-guide dans sa lampe. Touchez ensuite chacun des quatre braseros et maintenez, jusqu’à ce que tous brûlent en même temps."),
  wayside: goal("Wake an old camp on the trail", "Réveillez un vieux camp sur le sentier",
    "Half way to the next tower stands a dark lantern with a chest. Touch the lantern, then open the chest: it holds things for your next Wayspark.",
    "À mi-chemin de la prochaine tour, il y a une lanterne éteinte et un coffre. Touchez la lanterne, puis ouvrez le coffre : il contient de quoi faire votre prochaine étincelle."),
  next_spark: goal("Make another Wayspark", "Fabriquez une autre étincelle", "Four glow crystals around one gold ingot. The old camps on the trails have some of it.", "Quatre cristaux luisants autour d’un lingot d’or. Les vieux camps des sentiers en ont une partie."),
  all_lamps: goal("Light all four Waylamps", "Allumez les quatre lampes-guides", "Each tower needs a Wayspark of its own. Lose only a few flames, and the lamp gives it back.", "Chaque tour veut sa propre étincelle. Si vous ne perdez que quelques flammes, la lampe vous la rend."),
  lights_home: goal("Follow the lights home", "Suivez les lumières jusqu’au camp",
    "All four towers burn. Follow the lights along the old trail back to where you began: the ground there has begun to glow.",
    "Les quatre tours brillent. Suivez les lumières le long du vieux sentier jusqu’à votre point de départ : là-bas, le sol s’est mis à luire."),
  glow_arrows: goal("Make sixteen Glow Arrows", "Préparez seize flèches luisantes",
    "Lay eight arrows around one glow crystal, twice. Under the glowing ground are braziers too high to reach: a Glow Arrow lights them from afar.",
    "Posez huit flèches autour d’un cristal luisant, deux fois. Sous le sol qui luit, des braseros sont trop hauts pour vous : une flèche luisante les allume de loin."),
  last_spark: goal("Make one more Wayspark", "Fabriquez une dernière étincelle", "There is a fifth lamp, hidden deep under the glowing ground. It needs a Wayspark like the others.", "Il y a une cinquième lampe, cachée tout au fond, sous le sol qui luit. Elle veut une étincelle-guide, comme les autres."),
  lid: goal("Break the old lid", "Brisez le vieux couvercle",
    "Dig down where the ground glows. Break the violet lid with a diamond pickaxe and keep three umbrite from it. The hole below is deep: a glider helps, and warm air catches you.",
    "Creusez là où le sol luit. Brisez le couvercle violet avec une pioche en diamant et gardez-en trois umbrites. Le trou est profond : un planeur aide, et l’air chaud vous retient."),
  descend: goal("Reach the old camp in the Well", "Rejoignez le vieux camp du Puits", "Go down to the floor. An old bed stands by the wall, with a chest beside it. Touch the bed once: if you faint, you wake up here.", "Descendez jusqu’en bas. Un vieux lit est près du mur, un coffre à côté. Touchez une fois le lit : si vous vous évanouissez, vous vous réveillerez ici."),
  deep_lamp: goal("Turn four flames to gold", "Changez quatre flammes en or",
    "Put the Wayspark and three umbrite in the lamp. Light a brazier with a Glow Arrow. Wait until the Dimming bends down over the flame, then shoot it: the flame turns to gold.",
    "Mettez l’étincelle et trois umbrites dans la lampe. Allumez un brasero avec une flèche luisante. Attendez que l’Éteignoir se penche sur la flamme, puis tirez-lui dessus : la flamme devient d’or."),
  free: goal("Keeper of the Ring", "Gardien de l’Anneau",
    "You did it: all five lamps burn. To go up, stand by the deep lamp and hold jump: the warm air carries you. Now build whatever you like.",
    "Vous avez réussi : les cinq lampes brûlent. Pour remonter, mettez-vous près de la lampe des profondeurs et maintenez saut : l’air chaud vous porte. Et maintenant, bâtissez ce qui vous plaît."),
} as const satisfies Record<string, GoalText>;
export type GoalId = keyof typeof GOAL_TEXT;

/** One line at the moment something needs saying. */
export const NOTICE_TEXT = {
  rest_day: { en: "You can sleep only when it is dark. From now on you wake up here.", fr: "On ne dort que la nuit. Mais désormais, vous vous réveillerez ici." },
  rest_watched: { en: "Monsters are too close. Chase them away, then sleep.", fr: "Des monstres rôdent tout près. Chassez-les, puis dormez." },
  rest_no_bed: { en: "You need a bed to sleep. Lay three wool over three planks at a crafting table.", fr: "Pour dormir, il faut un lit : trois laines au-dessus de trois planches, à l’établi." },
  // {n} is filled with the minutes until the morning.
  sheltered: { en: "You are safe in here. Morning comes in about {n} min.", fr: "Vous êtes à l’abri ici. Le matin vient dans environ {n} min." },
  rest_wait: { en: "Good night. The morning comes as soon as everybody lies in bed.", fr: "Bonne nuit. Le matin viendra dès que tout le monde sera au lit." },
  bed_gone: { en: "Your bed is gone or blocked, so you woke up at camp.", fr: "Votre lit a disparu ou n’a plus de place autour. Vous voilà au camp." },
  pack_there: { en: "Your things lie where you fell, for half an hour. The marker shows the way.", fr: "Vos affaires restent où vous êtes tombé une demi-heure. Le repère montre le chemin." },
  too_soft: { en: "This tool is too soft: the block breaks and leaves nothing.", fr: "Cet outil est trop tendre : le bloc casse et ne laisse rien." },
  not_hungry: { en: "You are full. Keep it for later.", fr: "Vous n’avez pas faim. Gardez-le pour plus tard." },
  hungry: { en: "You are hungry. Eat something, or your hearts will not come back.", fr: "Vous avez faim. Mangez, ou vos cœurs ne reviendront pas." },
  fish_water: { en: "Aim at open water to cast.", fr: "Visez la surface de l’eau pour lancer la ligne." },
  fish_wait: { en: "Watch the float. Reel in when it dips.", fr: "Surveillez le flotteur. Ferrez quand il plonge." },
  fish_bite: { en: "A bite! Reel in now!", fr: "Ça mord ! Ferrez !" },
  fish_caught: { en: "River trout! Cook it in a furnace.", fr: "Une truite ! Faites-la cuire au four." },
  fish_left: { en: "The line came loose.", fr: "La ligne s’est décrochée." },
  no_arrows: { en: "No arrows in your pack.", fr: "Plus de flèches dans le sac." },
  nearly_worn: { en: "This tool is nearly worn out.", fr: "Cet outil est presque usé." },
  tamed_horse: { en: "The horse trusts you. Touch it to climb on, and crouch to get off.", fr: "Le cheval vous fait confiance. Touchez-le pour monter, accroupissez-vous pour descendre." },
  tamed_wolf: { en: "Tap your wolf to sit or follow. Throw a stick or pickaxe to play fetch!", fr: "Touchez le loup pour qu’il s’assoie ou vous suive. Il rapporte les bâtons et les pioches que vous lancez !" },
  feed_two: { en: "Now feed another one close by, and they will have a young one.", fr: "Nourrissez-en un autre tout près, et ils auront un petit." },
  pen_full: { en: "There are enough of them here. A new pen farther off has room for more.", fr: "Il y en a assez ici. Un autre enclos plus loin en accueillera d’autres." },
  ride_tight: { en: "There is no room to ride here. Lead your horse to a more open place.", fr: "Pas assez de place pour monter ici. Menez votre cheval dans un endroit plus dégagé." },
  lamp_needs: { en: "This lamp needs a Wayspark. You make one at a crafting table.", fr: "Cette lampe veut une étincelle-guide. On la fabrique à l’établi." },
  ring_whole: { en: "All four towers burn! The old trails are lighting up. Follow them back to camp.", fr: "Les quatre tours brillent ! Les vieux sentiers s’éclairent. Suivez-les jusqu’au camp." },
  lid_hard: { en: "This pickaxe is too soft. Only a diamond one breaks the lid.", fr: "Cette pioche est trop tendre. Seule une pioche en diamant brise le couvercle." },
  lid_beside: { en: "No pickaxe breaks bedrock. The way in is the lid, right under the glowing ground.", fr: "Aucune pioche ne brise la roche-mère. Passez par le couvercle, juste sous le sol qui luit." },
  deep_needs: { en: "The deep lamp needs a Wayspark and three umbrite. You find umbrite in the old lid above.", fr: "Cette lampe veut une étincelle-guide et trois umbrites. L’umbrite est là-haut, dans le vieux couvercle." },
  deep_wakes: { en: "The Dimming wakes. Light a brazier with a Glow Arrow, and shoot when it bends over the flame.", fr: "L’Éteignoir s’éveille. Allumez un brasero d’une flèche luisante, et tirez quand il se penche dessus." },
  deep_again: { en: "The Dimming is still tired from last time. Every hit counts a little now.", fr: "L’Éteignoir est encore fatigué de la dernière fois. Chaque coup compte un peu." },
  deep_rests: { en: "The Dimming lies down to rest. Gold flames stay gold. Touch the lamp to wake it again.", fr: "L’Éteignoir se repose. Les flammes d’or restent allumées. Touchez la lampe pour le réveiller." },
  flame_gold: { en: "Gold! That flame stays lit for good. Three more to go.", fr: "De l’or ! Cette flamme ne s’éteindra plus. Encore trois." },
  sparks_fall: { en: "Glow Arrows fell behind that pillar. Go and pick them up.", fr: "Des flèches luisantes sont tombées derrière ce pilier. Allez les ramasser." },
  storm_sheds: { en: "The Dimming splits in two and drops a bundle of Glow Arrows beside the old bed.", fr: "L’Éteignoir se déchire en deux et lâche un paquet de flèches luisantes près du vieux lit." },
  shot_through: { en: "That went right through. Wait until it bends down over a flame, then shoot.", fr: "Le tir est passé à travers. Attendez qu’il se penche sur une flamme, puis tirez." },
  out_of_glow: { en: "No Glow Arrows left. Gold flames stay gold: go and make more, then come back.", fr: "Plus de flèches luisantes. Les flammes d’or restent allumées : allez en refaire, puis revenez." },
  storm_worn: { en: "The Dimming is getting weak. It bends down for longer, and every flame it takes drops more arrows.", fr: "L’Éteignoir faiblit. Il se penche plus longtemps, et chaque flamme soufflée fait tomber des flèches." },
  storm_splits: { en: "The Dimming splits in two.", fr: "L’Éteignoir se déchire en deux." },
  sail: { en: "A good place to glide. Step off the edge, then hold jump: your glider opens.", fr: "Un bon endroit pour planer. Avancez dans le vide, puis maintenez Sauter : le planeur s’ouvre." },
  waycamp_lit: { en: "The old camp is lit again. Look in its chest: there is something for your next Wayspark.", fr: "Le vieux camp est rallumé. Ouvrez son coffre : il y a de quoi faire la prochaine étincelle." },
  proud_win: { en: "You lost hardly a flame! The lamp gives your Wayspark back.", fr: "Presque aucune flamme perdue ! La lampe vous rend l’étincelle." },
  proud_last: { en: "You lost hardly a flame! The lamp gives your Wayspark back. Keep it: you will need it once more.", fr: "Presque aucune flamme perdue ! La lampe vous rend l’étincelle. Gardez-la : elle servira encore une fois." },
  proud_deep: { en: "You lost hardly a flame, even down here! The lamp gives your three umbrite back.", fr: "Presque aucune flamme perdue, même ici ! La lampe vous rend vos trois umbrites." },
  ring_burns: { en: "The ring is whole. All five lamps burn, and the Dimming will not come back.", fr: "L’anneau est entier. Les cinq lampes brûlent, et l’Éteignoir ne reviendra plus." },
} as const satisfies Record<string, Line>;
export type NoticeId = keyof typeof NOTICE_TEXT;

/** What a player is called, by how many of the old lamps burn. */
export const TITLE_TEXT = {
  lamplighter: { en: "Lamplighter", fr: "Allumeur de lampes" },
  trailkeeper: { en: "Keeper of the Trails", fr: "Gardien des Sentiers" },
  ringkeeper: { en: "Keeper of the Ring", fr: "Gardien de l’Anneau" },
} as const satisfies Record<string, Line>;
export type TitleId = keyof typeof TITLE_TEXT;

/** Optional goals for people who like lists, by the ids of src/sim/almanac.ts. */
export const ALMANAC_TEXT = {
  five_picks: goal("Five Pickaxes", "Cinq pioches", "Make a pickaxe of wood, stone, iron, gold and diamond.", "Fabriquez une pioche en bois, en pierre, en fer, en or et en diamant."),
  full_iron: goal("Dressed in Iron", "Tout en fer", "Wear a full set of iron armor.", "Portez une armure de fer complète."),
  full_diamond: goal("Shine", "Ça brille", "Wear a full set of diamond armor.", "Portez une armure de diamant complète."),
  long_arm: goal("The Long Arm", "Le bras long", "Make a grapple line and hook something with it.", "Fabriquez un grappin et accrochez-le quelque part."),
  first_flight: goal("Leather Wings", "Des ailes de cuir", "Make a glider and stay in the air for ten seconds.", "Fabriquez un planeur et restez dix secondes en l’air."),
  every_dish: goal("Well Fed", "La table est mise", "Eat bread, stew, pie and every kind of cooked meat.", "Mangez du pain, un ragoût, une tarte et toutes les viandes cuites."),
  farmer: goal("Green Thumb", "La main verte", "Harvest thirty ripe wheat or carrot plants.", "Récoltez trente plants de blé ou de carottes à maturité."),
  shepherd: goal("All Colors", "Toutes les couleurs", "Hold wool in white, red, yellow, green and blue.", "Ayez de la laine blanche, rouge, jaune, verte et bleue."),
  rider: goal("In the Saddle", "Au galop", "Tame a horse and ride a thousand blocks.", "Apprivoisez un cheval et parcourez mille blocs à cheval."),
  good_dog: goal("Good Dog", "Bon chien", "Win over a wolf with bones.", "Gagnez l’amitié d’un loup avec des os."),
  bright_house: goal("Bright House", "Maison claire", "Set thirty torches or lanterns.", "Posez trente torches ou lanternes."),
  glazier: goal("Room with a View", "Chambre avec vue", "Set twelve blocks or panes of glass.", "Posez douze blocs ou vitres de verre."),
  mason: goal("Stone on Stone", "Pierre sur pierre", "Place a thousand blocks.", "Posez mille blocs."),
  door_windows: goal("A Door and Two Windows", "Une porte et deux fenêtres", "Build a room with a light, a roof, one door and two windows.", "Bâtissez une pièce avec une lumière, un toit, une porte et deux fenêtres."),
  library: goal("Quiet, Please", "Silence, on lit", "Set six bookshelves.", "Posez six bibliothèques."),
  night_watch: goal("Night Watch", "Garde de nuit", "Defeat ten zombies, ten skeletons and ten spiders.", "Battez dix zombies, dix squelettes et dix araignées."),
  deep_pockets: goal("Deep Pockets", "Poches profondes", "Collect sixteen diamonds.", "Récoltez seize diamants."),
  naturalist: goal("One of Everything", "Un peu de tout", "Pick up or make a hundred different things.", "Ramassez ou fabriquez cent objets différents."),
  ten_dawns: goal("Ten Mornings", "Dix matins", "See the morning ten times.", "Voyez le jour se lever dix fois."),
  proud_ring: goal("Steady Hands", "Des mains sûres", "Light all four towers with so few flames lost that each gives its Wayspark back.", "Allumez les quatre tours en perdant très peu de flammes : chacune doit vous rendre son étincelle."),
  unbroken: goal("Still Standing", "Toujours debout", "Wake the deep lamp without ever fainting.", "Réveillez la lampe des profondeurs sans jamais vous évanouir."),
} as const satisfies Record<string, GoalText>;
export type AlmanacId = keyof typeof ALMANAC_TEXT;
