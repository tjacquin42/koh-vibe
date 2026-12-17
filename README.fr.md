# Koh-Vibe

*[English version](README.md)*

[![Place de marché](https://vsmarketplacebadges.dev/version-short/tjacquin42.koh-vibe.svg?label=marketplace)](https://marketplace.visualstudio.com/items?itemName=tjacquin42.koh-vibe)
[![Open VSX](https://img.shields.io/open-vsx/v/tjacquin42/koh-vibe?label=open%20vsx)](https://open-vsx.org/extension/tjacquin42/koh-vibe)
[![Licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

Toutes vos sessions Claude Code dans une seule vue : celles de tous les projets, de toutes
les fenêtres et de tous les éditeurs de la machine — avec leur statut, ce qu'elles sont en
train de faire, et votre consommation.

![Le panneau Koh-Vibe : les sessions rangées par dossier, une pastille de statut par ligne, la consommation et les réglages](https://raw.githubusercontent.com/tjacquin42/koh-vibe/d348d505f3023aae94335951687c7fb1b2819884/docs/screenshot.png)

> **macOS uniquement.** Les carillons passent par `afplay`, le jeton de consommation est lu
> dans le trousseau du système, et les ponts de hooks sont des scripts zsh. Rien ici ne
> prétend marcher ailleurs.

## Ce qu'il faut avoir

- **macOS**, pour les raisons ci-dessus.
- **[Claude Code](https://claude.com/claude-code)**, utilisé depuis cette machine. Koh-Vibe
  observe les sessions que vous lancez ; il n'en démarre une que si vous le lui demandez.
- **VSCode 1.94** ou plus récent, ou un fork qui le suit — Cursor et Antigravity sont ceux
  avec lesquels il sert tous les jours.
- **Les hooks de Claude Code**, posés en un clic depuis la vue. Rien ne s'affiche dans la
  liste tant qu'ils ne le sont pas — voir [Poser les hooks](#poser-les-hooks).

## Installation

Cherchez **Koh-Vibe** dans la vue Extensions, ou lancez :

```
ext install tjacquin42.koh-vibe
```

Rechargez ensuite la fenêtre, ouvrez la vue Koh-Vibe dans la barre d'activité, et posez les
hooks.

Les forks de VSCode — Cursor, Windsurf, VSCodium, Antigravity — n'atteignent pas la place de
marché de Microsoft : ils lisent [Open VSX](https://open-vsx.org/extension/tjacquin42/koh-vibe),
où Koh-Vibe est publiée également, dans la même version. Cherchez-y **Koh-Vibe**, ou
récupérez le `.vsix` depuis cette page et posez-le par *Extensions : Installer à partir d'un
VSIX…*.

Construire le paquet vous-même reste possible, [plus bas](#depuis-les-sources) ; c'est une
commande.

### Poser les hooks

Rien ne s'affiche tant que Claude Code ne dépose pas ses événements. Ouvrez la vue Koh-Vibe
et cliquez sur *Hooks non installés*, ou lancez **Koh-Vibe: Installer les hooks** depuis la
palette.

Le script ajoute neuf hooks à `~/.claude/settings.json`, **sauvegarde le fichier avant d'y
toucher**, et refuse d'écrire si son empreinte a changé entre-temps. Les hooks que vous aviez
déjà sont préservés — Koh-Vibe pose les siens à côté et ne remplace rien — et votre statusline
n'est pas touchée. **Koh-Vibe: Désinstaller les hooks** défait exactement cela.

Le même geste installe le **skill `koh-vibe`** dans `~/.claude/skills/` (ou
`$CLAUDE_CONFIG_DIR/skills/`) : ce qu'une conversation Claude Code doit savoir pour agir sur le
tableau de bord — dans quel dossier elle est, comment ranger une conversation, comment écrire les
règles d'un dossier, quels fichiers elle peut toucher. Demandez à une conversation « range-toi
dans le dossier VIDEO » : elle sait comment faire. Chaque nouvelle version de l'extension met le
skill à jour d'elle-même ; une copie modifiée à la main n'est jamais écrasée sans vous le
demander, et une copie supprimée n'est pas remise. Désinstaller les hooks le retire.

### Depuis les sources

Depuis le terminal intégré de l'éditeur où vous la voulez :

```bash
git clone https://github.com/tjacquin42/koh-vibe.git
cd koh-vibe
pnpm install
sh install.sh
```

`install.sh` compile, empaquette sous un numéro de version jetable et installe dans l'éditeur
auquel son terminal appartient — VSCode, Cursor ou Antigravity, celui qui le lance. Rechargez
ensuite la fenêtre (*Developer: Reload Window*). Le numéro vient de l'horloge pour que chaque
installation tombe dans un dossier neuf : celui de `package.json` ne bouge qu'à la livraison,
et réinstaller sous le même numéro laisse l'éditeur servir ce qu'il avait déjà.

### Koh-Vibe 1, l'interface classique

Koh-Vibe 2.0 réunit les deux interfaces dans une seule extension : la nouvelle par défaut, et
les vues en arbre de Koh-Vibe 1 à un réglage près — **Koh-Vibe › Interface**, ou *Koh-Vibe :
Passer de la nouvelle interface à la classique, ou l'inverse* dans la palette. Les hooks, les
sons et vos dossiers sont les mêmes dans les deux ; changer demande de recharger la fenêtre.

Pour installer Koh-Vibe 1 elle-même, figée en **1.5.0** :

- depuis l'éditeur : dans la vue Extensions, Koh-Vibe → *Installer une version spécifique…* →
  1.5.0 — puis coupez ses mises à jour automatiques, sinon la 2.0 la remplace à la suivante ;
- depuis les sources : la branche [`v1`](https://github.com/tjacquin42/koh-vibe/tree/v1), puis
  les mêmes étapes que ci-dessus :

```bash
git clone -b v1 https://github.com/tjacquin42/koh-vibe.git
cd koh-vibe
pnpm install
sh install.sh
```

Un éditeur n'accueille qu'un Koh-Vibe à la fois : la 1.5.0 et la 2.0 ont le même identifiant,
installer l'une remplace l'autre.

## Ce que ça affiche

- **Les sessions vivantes**, triées par ce qui réclame votre attention : celles qui vous
  attendent d'abord, puis celles qui travaillent, puis celles qui viennent de finir.
- **Une pastille de statut** par session — même glyphe, cinq couleurs — et, à côté, le projet,
  la branche et l'outil en cours d'exécution. La ligne porte le nom de l'onglet : le titre que
  vous lui avez donné, sinon celui que Claude a engendré, sinon le dernier prompt.
- **Les conversations terminées** restent dans la liste, grisées et dans leur dossier, tant
  que *Sessions persistantes* est coché dans les réglages (il l'est par défaut). Décoché,
  fermer un onglet retire la ligne — sauf dans un dossier : une conversation qui y est rangée
  ne quitte jamais la liste d'elle-même. *Fermé récemment*, une vue à part, retient dans les
  deux cas les dix conversations terminées le plus récemment.
- **Sessions temporaires** est le dossier où une conversation atterrit tant qu'on ne l'a pas
  glissée dans un dossier. Laissée là 24 heures sans activité, elle quitte la liste et son
  onglet se ferme — un réglage désactive ce comportement.
- **Fermer une conversation** avec l'icône corbeille qui apparaît au survol d'une ligne
  vivante. Elle ferme son onglet Claude Code et retire la ligne — la conversation passe dans
  *Fermé récemment* — en un clic, quoi que dise *Sessions persistantes* : ce réglage concerne
  les onglets que vous fermez vous-même. Un onglet restauré est fermé sur place, sans être
  ouvert. Quand aucun onglet n'est trouvé — une conversation dans un terminal, dans
  l'application de bureau Claude, ou dans un projet qu'aucune fenêtre n'a ouvert — la ligne
  est simplement retirée de la liste. Sur une ligne grisée, l'icône la retire pour de bon. Une
  conversation qui se termine avant son premier message — Claude Code en démarre une pour chaque
  panneau qu'il ouvre — ne laisse ni ligne ni historique : il n'y a rien où revenir.
- **Ce que chaque session fait tourner**, en direct. Dépliez une ligne vivante et vous voyez les
  processus qu'elle a lancés : chaque commande en cours de l'outil Bash, et ce que ces commandes
  ont laissé derrière elles — un `pnpm dev` encore debout une heure après le retour de la
  commande qui l'a lancé, par exemple. Clic droit sur un processus pour *copier la commande*,
  entière là où la ligne a dû la couper, *copier le pid*, ou *terminer le processus* avec tout ce
  qu'il a lancé, après une confirmation qui nomme la commande. Une commande lancée par un
  *sous-agent* porte sa propre icône, et l'infobulle nomme l'agent. Rien dans la table des
  processus ne permettrait de le savoir : les sous-agents tournent dans le processus même de la
  conversation, donc leurs commandes y sont indiscernables des siennes. C'est Claude Code qui le
  dit, dans ses hooks, et c'est de là que l'information vient. Un processus qu'une session a
  lancé *détaché*, sortie redirigée vers un fichier, est lui aussi remis sous elle, alors même
  que le système l'en a détaché.
- **Processus**, une vue à part, pour ce qu'aucune conversation ne porte à elle seule. Les
  *serveurs MCP* de toutes les sessions y vivent, plutôt que sous chaque conversation : Claude
  Code démarre son propre jeu par conversation, donc répéter trois lignes identiques dans chaque
  session noyait le travail qui, lui, diffère. En dessous, *Sans session* liste les processus que
  plus rien ne porte — un serveur de développement dont la conversation a disparu, qui tient
  encore son port. Ceux-là ne peuvent pas apparaître sous une session par construction : un
  processus qui perd son parent est rattaché au processus 1, ce qui le sort de l'arbre de toutes
  les sessions. Ce qui a été rattaché est souvent le shell dans lequel une commande tournait, avec
  le serveur qui tient le port juste en dessous : chaque ligne se déplie donc sur ce qu'elle cache.
  On les trouve en cherchant un moteur de développement n'importe où dans l'arbre d'un processus
  rattaché, puis en gardant ceux qui travaillent dans un dossier ouvert par cette fenêtre ou dans
  le répertoire d'une conversation. Un processus qui travaille ailleurs, ou qu'un terminal ouvert
  tient encore, n'est volontairement pas listé.

  Une sortie propre ne laisse rien ici : Claude Code emporte ses enfants avec lui, donc recharger
  une fenêtre n'en produit pas. Un plantage, un `kill -9` ou une machine mise en veille, si.
- **Routines**, une vue à part : les agents que vous avez planifiés sur claude.ai, rangés selon
  leur prochaine exécution — *Aujourd'hui*, *Demain*, *Cette semaine*, *Plus tard* — avec, repliées
  sous *En pause*, celles qui sont suspendues et les exécutions uniques déjà passées. Un clic ouvre
  la routine sur claude.ai. Au survol d'une ligne, **lancez-la maintenant** — après confirmation,
  puisqu'un run agit pour de vrai — ou **mettez-la en pause** ; une routine en pause propose
  **réactiver** à la place. Le clic droit copie son lien.
- **Artifacts**, une vue à part : les pages que vous avez publiées sur claude.ai, **rangées par
  projet** — un dossier chacun, *Divers* en dernier — les épinglées d'abord, puis les plus
  récemment mises à jour. Au-dessus des projets, *Épinglés* et *Récents* (les dix dernières mises
  à jour) regroupent ces pages une seconde fois, chacune restant aussi dans son projet. Une page publiée depuis une session va d'elle-même dans le dossier du
  dépôt de cette session ; une page jamais rangée s'affiche sous le projet que nomme son titre,
  s'il y en a un. Glissez des pages d'un dossier à l'autre, ou clic droit → *Ranger dans un
  projet…*, plusieurs à la fois ; clic droit sur un dossier pour le renommer. Un clic ouvre une
  page ; au survol, épinglez-la ou désépinglez-la ; le clic droit permet de la **renommer** ou de
  copier son lien.

  Le rangement reste sur cette machine : claude.ai n'a pas de dossiers pour les artifacts, rien
  n'en est donc envoyé là-bas.

  Les deux vues n'interrogent claude.ai que lorsqu'elles sont ouvertes, au plus une fois toutes
  les cinq minutes, et partagent ce qu'elles lisent entre les fenêtres. Un appel qui échoue est
  noté dans le canal de sortie *Koh-Vibe* — voir
  [ce qui quitte la machine](#vos-données-et-ce-qui-quitte-la-machine).
- **Votre consommation** sur cinq heures et sept jours — et par modèle, quand votre offre en
  compte un à part — avec l'échéance de remise à zéro.
- **Un clic** sur une session ouvre ou reprend sa fenêtre, où qu'elle soit — y compris une
  session fermée.

## S'en servir

**Ranger.** Créez des dossiers, glissez-y des sessions, donnez-leur une couleur. L'ordre à
l'intérieur d'un dossier se fixe à la main et ne bouge plus : une session ouverte plus tard
se pose à la fin sans bousculer ce qui a été placé. Les dossiers eux-mêmes se glissent de la
même façon — déposez-en un sur un autre pour le placer devant, ou sur *Sessions temporaires* pour
l'envoyer à la fin.

**Épingles et couleurs.** Dans les nouvelles vues, clic droit sur une conversation → *Épingler en
haut du dossier* : les conversations épinglées restent au-dessus des autres de leur dossier — ou
des temporaires — et se trient entre elles comme le reste. *Couleur* écrit son titre dans l'une
des couleurs des dossiers, choisie parmi les pastilles du menu. Tout ce qu'un clic droit demande
ensuite — un nom, une couleur, un dossier, une confirmation — se fait dans le menu lui-même,
jamais dans une fenêtre de l'éditeur.

**Nouvelle session.** Le bouton **+** du titre de la vue ouvre un nouvel onglet Claude Code —
une conversation neuve dans le dossier de la fenêtre. Survolez un dossier : le même **+**
apparaît à droite de sa ligne (le clic droit le propose aussi, *Nouvelle session ici*) et
range la conversation dans ce dossier dès qu'elle apparaît, pour qu'elle ne soit pas
temporaire.

**Règles de dossier.** Un dossier peut porter des règles, comme un skill qui lui serait attaché :
ce qui y est écrit s'ajoute au contexte de chaque conversation rangée dans le dossier, à son
message suivant — une nouvelle, une glissée dedans, une déjà là quand les règles changent. Elles
ne sont renvoyées que lorsqu'elles changent, et une conversation qui quitte le dossier apprend
qu'elles ne s'appliquent plus. Clic droit sur un dossier → *Ajouter une règle…* ouvre une
conversation rangée dedans, son prompt déjà commencé avec le dossier et le skill
`koh-vibe`, qui demande quelle règle ajouter ; *Voir les règles* ouvre le fichier
pour les écrire à la main. Il faut réinstaller les hooks une fois, pour que celui des règles
soit ajouté.

**Sonner.** Un carillon quand une session se met à vous attendre, un autre quand elle vient
de finir : **Attente** et **Fin**, deux sons d'interface courts
([Kenney](https://kenney.nl/assets/interface-sounds), CC0) qui voyagent dans le paquet, nommés
d'après ce qu'ils annoncent. Ce sont les deux seuls, les mêmes pour tous les dossiers et toutes
les conversations : la seule chose à régler est leur volume. À 0 %, rien n'est joué.

**Retirer.** Clic droit sur une session → *Retirer de la liste*. Rien n'est arrêté : Claude
Code tourne dans son terminal, et une session encore vivante réapparaîtra à son prochain
événement.

**Sessions persistantes.** La première ligne des réglages, une case à cocher, décide de ce que
fermer un onglet fait à sa ligne. Cochée — le défaut — la conversation reste dans la liste,
grisée, dans son dossier, avec une pastille éteinte et l'heure de sa fermeture ; les cinquante
plus récentes hors de tout dossier sont gardées, et *Retirer de la liste* en enlève une pour de
bon. Décochée, fermer l'onglet retire la ligne ; les lignes déjà grisées restent dans les deux
cas. Une conversation rangée dans un dossier reste quels que soient le réglage, son âge ou le
nombre de lignes grisées — même quand il n'y a plus rien à reprendre : seuls *Retirer de la
liste* ou la corbeille l'enlèvent. Le survol de la ligne donne la même explication.

**Sessions temporaires.** La seconde case. Une conversation rangée dans aucun dossier est
temporaire : après 24 heures sans activité, elle quitte la liste, et son onglet se ferme avec
elle — *Fermé récemment* peut la ramener. Un onglet que Koh-Vibe ne peut pas distinguer d'un
autre (deux onglets du même titre) n'est jamais fermé dans votre dos : la ligne reste dans la
liste, à vous de la fermer. Ranger une conversation dans un dossier la garde pour de bon.
Décochée, les conversations temporaires restent jusqu'à ce que vous les retiriez.

**Onglets de l'éditeur.** La ligne sous les cases choisit la barre d'onglets de l'éditeur : tous
les onglets, un seul, ou aucun. Avec *un seul*, seule la conversation courante s'affiche, en
titre, et c'est la liste des sessions qui permet de passer de l'une à l'autre. C'est le réglage
de l'éditeur lui-même, `workbench.editor.showTabs` : le changer ici ou dans les réglages de
l'éditeur revient au même.

**Rouvrir.** Un clic sur une conversation terminée — ligne grisée, ou entrée de *Fermé
récemment* — la ramène : dans l'onglet d'éditeur où elle tournait, ou dans un terminal neuf
posé sur son dossier, selon d'où elle venait. L'onglet d'éditeur seulement si Claude Code
retrouvera la conversation depuis cette fenêtre — son transcript sous le projet de la fenêtre,
et non masqué de sa liste de sessions ; sinon un terminal la reprend, ce qui marche de partout.
Un onglet restauré que personne n'a encore ouvert est simplement ramené devant, jamais ouvert
une seconde fois.
Pendant qu'elle revient, la ligne tourne à la place de sa pastille — quelques secondes passent
entre le clic et l'apparition de la conversation, sans que rien d'autre ne bouge — et ne prend
pas de second clic, qui ouvrirait un second onglet. Le spinner s'efface quand la conversation
est de nouveau ouverte, ou après trente secondes sans elle.

**Clavier.** Les nouvelles vues ont des raccourcis, tous avec **⌘** (**Ctrl** sous Windows et
Linux), actifs seulement quand la vue a le focus — ailleurs, ⌘N, ⌘F et les autres gardent leur
sens. Chacun est indiqué entre parenthèses dans l'infobulle de ce qu'il fait. Dans la barre
latérale : **⌘N** une nouvelle session, **⌘,** les réglages, **⌘O** le cockpit, **⌘F** la
recherche, **⌘1** à **⌘5** les onglets dans l'ordre où ils sont. Sur les artifacts et les process,
**⌘-** replie toutes les sections et **⌘+** les déplie ; **⌘T** range les artifacts et **⌘R** relit
les routines. Dans le cockpit, **⌘1** à **⌘5** choisissent une vue. **Échap**, seule, ferme les
réglages ou la fiche d'une session.

## Réglages et commandes

Les réglages de Koh-Vibe vivent dans sa propre vue **Réglages**, en bas du panneau, et non
dans ceux de l'éditeur : trois cases à cocher — *Sessions persistantes*, *Sessions
temporaires* et *Pastilles animées* — la barre d'onglets de l'éditeur, et le volume des
carillons.

Depuis la palette de commandes, sous **Koh-Vibe** :

| Commande | Ce qu'elle fait |
|---|---|
| *Installer les hooks* / *Désinstaller les hooks* | ajoute les hooks de Koh-Vibe à `~/.claude/settings.json` et son skill à `~/.claude/skills/`, ou les retire |
| *Rafraîchir* | relit le registre de Claude Code et ramène toute conversation vivante que la liste a perdue |
| *Nouvelle session* | ouvre un onglet Claude Code, rangé dans le dossier de la fenêtre |
| *Nouveau dossier* | crée un dossier |
| *Volume des carillons* | le volume des deux carillons |
| *Rafraîchir la consommation* | force un relevé, sinon mis en cache cinq minutes |
| *Rafraîchir les routines* · *Rafraîchir les artifacts* | relit la liste sur claude.ai, sinon mise en cache cinq minutes |

Le reste — rouvrir, fermer, renommer, colorer, lancer ou mettre en pause une routine, renommer,
épingler ou ranger un artifact — est sur le clic droit de la ligne concernée.

## Vos données, et ce qui quitte la machine

**Rien n'est envoyé nulle part, et il n'y a aucune télémétrie.** Koh-Vibe ne parle qu'à
Anthropic : pour vos chiffres de consommation, au plus une fois toutes les cinq minutes ; pour vos
routines et vos artifacts, au plus une fois toutes les cinq minutes et seulement tant que leur vue
est ouverte ; et pour ce que vous demandez à ces deux vues — lancer, mettre en pause, renommer,
épingler — au moment où vous cliquez. Le jeton OAuth dont il a besoin est celui que Claude Code
garde dans le trousseau du système — jamais journalisé, jamais écrit sur le disque. Aucun prompt,
aucun transcript, aucun chemin ne quitte la machine. Un appel qui échoue est noté dans le canal de
sortie *Koh-Vibe* avec sa méthode, son chemin, son statut et le motif que l'API donne d'un refus —
jamais un en-tête, et rien d'autre d'un corps.

Tout le reste tient dans `~/.koh-vibe/` :

| | |
|---|---|
| `bin/` | le pont et le hook des règles de dossier, copiés à l'installation des hooks |
| `events/` | le spool : un fichier par événement, consommé puis effacé — et réduit aux plus récents quand aucun éditeur n'est ouvert pour les consommer |
| `events/rejected/` | ce qui n'a pas pu être lu, gardé deux semaines plutôt que jeté |
| `sessions/` | l'état réduit, un fichier par session |
| `requests/` | les demandes de mise au premier plan, de réouverture et de fermeture, d'une fenêtre à l'autre |
| `locks/` | quelle fenêtre est en train de vider le spool |
| `backups/` | les copies de `settings.json` prises avant chaque pose de hooks |
| `groups.json` | les dossiers, leurs couleurs et l'ordre choisi |
| `rules/` | les règles de chaque dossier, un fichier par dossier |
| `rules-seen/` | la version des règles de son dossier que chaque conversation a reçue |
| `closed.json` | les dix conversations fermées le plus récemment |
| `settings.json` | le volume des carillons et les réglages de la liste |
| `usage.json` | le dernier relevé de consommation, mis en cache |
| `transcripts.json` | ce que chaque transcript a donné à sa dernière lecture — noms, compteurs — pour qu'une fenêtre qui s'ouvre ne lise que ce qui s'y est ajouté depuis |
| `routines.json` | la dernière liste de routines lue sur claude.ai, en cache |
| `artifacts.json` | la dernière liste d'artifacts lue sur claude.ai, en cache |
| `artifact-projects.json` | le projet sous lequel chaque artifact est rangé |

Ces fichiers sont **partagés entre toutes les fenêtres et tous les éditeurs** de la machine :
un dossier créé d'un côté apparaît de l'autre, et un réglage changé une fois vaut partout.
Désinstaller l'extension ne les efface pas ; supprimer le dossier suffit à repartir de zéro.

## Comment ça marche

Les hooks de Claude Code appellent un **pont shell** qui n'interprète rien : il recopie ce
qu'il reçoit dans le spool, n'écrit jamais sur la sortie standard, et sort toujours en
succès. Un pont qui analyserait le JSON pourrait échouer, et un hook qui échoue perturbe la
session qu'il observe — le seul comportement acceptable est de ne rien casser, quitte à
perdre un événement.

Toutes les fenêtres surveillent le spool, et **une seule à la fois le vide** : elle réduit les
événements en état, et toutes affichent l'état qu'elle a écrit. Ce tour est un petit fichier
qui nomme la fenêtre qui le tient ; si elle disparaît en le tenant, une autre le reprend
aussitôt. Chaque événement est ainsi appliqué une fois, dans l'ordre, quel que soit le nombre
de fenêtres et d'éditeurs ouverts. Les fichiers que vous modifiez vous-même — dossiers,
réglages — n'ont pas besoin de tour : ils sont fusionnés à trois voies (l'état lu, le nôtre,
et le plus frais relu juste avant d'écrire), pour que deux fenêtres qui rangent en même temps
ne s'effacent pas l'une l'autre. Un éditeur resté sur Koh-Vibe 1.5 ne prend pas de tour : il
vide le spool de son côté, comme le faisait chaque fenêtre jusque-là.

Une conversation quitte la liste quand elle se termine, quand vous la fermez, ou quand vous
la retirez — jamais parce qu'elle s'est tue : un onglet laissé ouvert une journée reste une
conversation. **Rafraîchir** lit le registre des processus de Claude Code
(`~/.claude/sessions/`) et ramène toute conversation vivante que la liste a perdue, dans le
dossier où elle était rangée. La même passe tourne à l'ouverture de la fenêtre, et quelques
secondes après qu'une conversation a disparu alors que son processus vit encore — la même
conversation ouverte dans deux éditeurs, dont l'un se ferme — avec une icône qui tourne à la
place du bouton pendant ce temps. Les onglets restaurés par l'éditeur mais jamais rouverts
sont listés comme n'importe quelle session inactive — l'onglet est ouvert, c'est ce qui
compte. L'éditeur ne résout que l'onglet actif, donc aucun processus Claude Code ne tourne
derrière les autres tant qu'ils ne sont pas affichés : un clic ramène l'onglet devant, et
Claude Code le reprend. *Retirer de la liste* masque une conversation jusqu'à sa prochaine
activité.

C'est ce même registre qui rend la liste des processus possible : c'est le seul endroit qui
relie une conversation à un pid, et tout ce qu'une session lance reste dans la descendance de
ce pid. La liste est donc une lecture de la table des processus du système, prise tant que le
panneau est ouvert et parcourue une fois par session — sans hook, et sans rien à installer.

## Nouveautés

La **1.5.0** met le côté cloud à côté de vos sessions et dit ce que chacune est en train de
faire :

- Des vues **Routines** et **Artifacts** : vos routines cloud programmées, et vos artifacts
  claude.ai rangés par projet, avec *Épinglés* et *Récents* en tête.
- Des **règles de dossier** : un dossier porte des règles que reçoit chaque conversation qui y
  est rangée.
- Une **recherche** parmi les conversations, les artifacts rangés et les fermées récemment.
- Une vue **Processus** : ce que chaque session exécute, en direct, sous-agents et processus
  détachés compris.
- La **barre d'onglets** de l'éditeur réglée depuis la vue Réglages, et un **skill**
  `koh-vibe` pour qu'une conversation connaisse son dossier et ses règles.

Après la mise à jour, lancez une fois *Koh-Vibe: Installer les hooks* : les règles de dossier
ont besoin d'un nouveau hook.

Chaque version, et ce qu'elle a changé, est dans le [changelog](CHANGELOG.md).

## Contribuer

Les contributions extérieures sont bienvenues — le flux, les commandes et ce que la revue
regarde sont dans [CONTRIBUTING.fr.md](CONTRIBUTING.fr.md). Le versionnement est décrit dans
[CLAUDE.md](CLAUDE.md) : une PR mergée sur `main` vaut une version, et la livraison la pose
toute seule.

## Crédits

*Koh* : « île » en thaï. Inspiré de
[open-vibe-island](https://github.com/Octane0411/open-vibe-island), qui fait la même chose
dans l'encoche du Mac. Aucun code n'en est repris.

Koh-Vibe est un projet indépendant. Il n'est ni affilié à Anthropic, ni approuvé ou
sponsorisé par Anthropic.

## Licence

[MIT](LICENSE).
