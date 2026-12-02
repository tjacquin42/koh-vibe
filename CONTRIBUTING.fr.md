# Contribuer

*[English version](CONTRIBUTING.md)*

Les contributions extérieures sont bienvenues. Cette page dit ce que le dépôt attend, pour
qu'une PR ne reparte pas sur un point que personne ne vous avait annoncé.

## Avant d'écrire du code

Ouvrez une issue d'abord, pour tout ce qui dépasse une correction. L'extension a un périmètre
volontairement étroit — observer les sessions Claude Code — et le moyen le plus sûr de faire
refuser un travail est de l'élargir sans en discuter.

Pour un bug, dites quel éditeur, quelle version de macOS, et ce que contient
`~/.koh-vibe/events/` au moment du problème. **Ne collez jamais un payload de hook tel quel** :
il porte des chemins absolus, des prompts, et parfois des secrets. Dites ce qu'il y a dedans,
pas ce qu'il dit.

## Le flux

Partez de `dev`, ouvrez votre PR vers `dev`. `main` ne reçoit que `dev`, et une PR mergée sur
`main` vaut une version livrée.

```bash
git switch -c fix/ce-que-vous-corrigez dev
```

Avant de pousser :

```bash
pnpm typecheck   # src et test
pnpm test
pnpm package     # prouve que l'extension se construit et s'empaquette encore
```

La CI lance ces trois commandes sur macOS, seule plateforme que l'extension sait servir. Elle
ne lit aucun secret : elle tourne donc sur les PR venues d'un fork comme sur les autres.

Le dépôt contient une seule extension, en deux paquets. La racine porte le manifeste, le
moteur (`src/`) et ses tests. `next/` porte les vues web et leur hôte, avec son propre
lockfile et ses propres tests — les trois mêmes commandes :

```bash
pnpm -C next install
pnpm -C next typecheck
pnpm -C next test
```

Le reste des scripts :

```bash
pnpm build       # date le paquet, puis assemble : out/main.js, out/install-hooks.cjs, dist/view
pnpm dev         # les mêmes fichiers en mode veille, et la vue servie par Vite — ce que lance F5
pnpm test:watch  # les tests relancés à chaque enregistrement
```

Rien n'est compilé fichier par fichier : le typeur ne fait que vérifier, et ce qui est livré
est assemblé depuis les sources par `next/scripts/build.mjs`. Les tests n'ont besoin d'aucun
build — l'installateur que lance « Installer les hooks » est appelé dans leur propre
processus, sur un dossier personnel jetable.

Les tests ne démarrent pas VSCode : `vscode` est résolu vers un bouchon
(`test/stubs/vscode.ts`), ce qui rend l'arbre, les commandes et le pont testables en
millisecondes. Le typeur, lui, travaille contre la vraie API — un bouchon qui divergerait de
ses signatures ne prouverait plus rien.

`scripts/make-icons.cjs` regénère les deux icônes à partir de la table de points qu'il
contient : c'est elle, la source du dessin.

Les charges utiles de hooks sous `test/fixtures/hooks` sont réelles.
`python3 scripts/capture-fixtures.py` en capture un jeu neuf : il pilote une courte session
Claude Code à travers un pseudo-terminal, dans un dossier jetable avec son propre spool —
demande de permission et les deux notifications comprises, qu'une session sans interface ne
déclenche jamais. Rien de chez vous n'est chargé ni écrit. Ce qu'il laisse est brut :
neutralisez une charge utile à la main avant d'en faire une fixture.

Pour essayer votre build pour de vrai, depuis le terminal intégré de l'éditeur où vous la
voulez :

```bash
sh install.sh    # puis : Developer: Reload Window
```

Il installe dans **cet** éditeur-là plutôt que dans celui qui détient `code` dans votre PATH —
Cursor livre son propre binaire nommé `code`, et certains éditeurs n'en posent aucun — et quand
le terminal n'appartient à aucun éditeur, il refuse au lieu de deviner. Il empaquette aussi sous
un numéro de version jetable, pour que l'installation atterrisse dans un dossier neuf et qu'un
rechargement la prenne toujours ; `package.json` n'est pas touché.

## Ce que la revue regarde

**Les tests viennent avec le changement, pas après.** Un comportement sans test est un
comportement que personne n'osera toucher plus tard. Un test qui passe pour la mauvaise raison
est pire qu'aucun : vérifiez qu'il échoue quand vous annulez le correctif.

**Les commentaires disent le pourquoi, jamais le quoi.** Le code dit déjà ce qu'il fait. Ce
qu'il ne peut pas dire, c'est le piège que vous avez évité — et c'est ça qu'il faut au suivant.

**Pas de `any`.** Le typeur est strict, variables inutilisées comprises. Si un type résiste
vraiment, un cast étroit commenté vaut mieux que d'assouplir tout le fichier.

**Rien de personnel dans le dépôt.** Aucun chemin absolu de votre machine, aucun nom de client,
aucun identifiant de session réel. Les fixtures utilisent `/Users/dev/projet`.

## Langue

**Le code est en anglais** : noms de symboles, commentaires, messages de commit, titres et
corps de PR, noms de branches, libellés d'issues.

**Les fichiers d'information sont bilingues** : `README.md` et `CONTRIBUTING.md` ont un jumeau
`.fr.md`. L'anglais fait foi, le français le suit ; les deux changent dans le même commit.
`CHANGELOG.md` est en anglais seul : la livraison engendre son en-tête à partir des titres de
PR, qui sont en anglais, et le détail en dessous s'écrit à la main dans la même langue.

**Le texte affiché suit l'utilisateur.** Aucune chaîne visible n'est écrite en dur dans une
langue : les libellés contribués passent par `package.nls.json`, ceux du code par
`vscode.l10n.t()`. La chaîne écrite dans le source est l'anglaise ;
`l10n/bundle.l10n.fr.json` porte le français.

Ajouter une langue tient en un fichier — `l10n/bundle.l10n.<lang>.json` — plus
`package.nls.<lang>.json` pour les libellés contribués. Une traduction manquante retombe sur
l'anglais et non sur une chaîne vide : un bundle partiel est donc parfaitement recevable.

## Le merge

Le propriétaire du dépôt est le seul relecteur, et `main` est protégée : pas de push direct,
une PR avec l'approbation du code owner, et une CI verte.

Rien ici ne promet qu'une contribution sera mergée. C'est un projet personnel ; le périmètre
reste étroit à dessein.
