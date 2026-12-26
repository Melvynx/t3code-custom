# Le T3 Code de Melvyn

Ma version de [T3 Code](https://github.com/pingdotgg/t3code), l'app open source de Theo qui pilote Claude Code et Codex avec tes abonnements. Même app, mon interface.

## Ce qui change

- Barre latérale : une ligne par chat, logo du modèle, statut en icône, archive au survol, projets vides masqués.
- Sous-chats : `/sous-chat` lance plusieurs chats, rangés en arbre sous leur parent.
- Zone de message compacte, avec le modèle, l'effort et les permissions juste en dessous.
- Icônes Phosphor, thème sombre façon Claude Code, onglets du navigateur façon Chrome.
- Images lues par l'agent affichées dans la conversation.

## Installer

Il faut un Mac, [Node.js](https://nodejs.org) 22 ou plus récent, Git, et Claude Code ou Codex déjà connecté.

Colle ce prompt dans Claude Code ou Codex :

```text
Installe le T3 Code de Melvyn sur mon Mac.

1. Vérifie que je suis sur macOS, que Git est installé et que Node.js est en version 22 ou plus. S'il manque quelque chose, dis-moi quoi et demande-moi avant de l'installer.
2. Clone https://github.com/Melvynx/t3code-custom dans ~/t3code-melvyn avec `git clone --depth 1`. Si le dossier existe déjà, ne supprime rien : regarde ce que c'est et demande-moi.
3. Lis melvyn/README.md et melvyn/install.sh, puis résume-moi en 3 lignes ce que le script va faire.
4. Lance `melvyn/install.sh` depuis le dossier cloné. L'installation prend plusieurs minutes : laisse-la finir. En cas d'erreur, corrige la cause sur ma machine, sans toucher à mon T3 Code officiel ni à ~/.t3.
5. Ouvre « T3 Code Melvyn » dans Applications et guide-moi pour connecter Claude ou Codex.
6. Vérifie avec moi que le thème sombre est actif et que `/sous-chat` apparaît quand je tape `/`.

Ensuite, demande-moi ce que je veux changer dans l'interface et modifie le code du dossier cloné pour moi.
```

Ou à la main :

```bash
git clone --depth 1 https://github.com/Melvynx/t3code-custom ~/t3code-melvyn
cd ~/t3code-melvyn && melvyn/install.sh
```

L'app s'installe à côté du T3 Code officiel, avec ses propres données dans `~/.t3-personal`. Détails et mise à jour : [melvyn/README.md](../melvyn/README.md).

### Sur Windows

Il faut Windows 10 ou 11, Node.js 22 ou plus récent, Git, et Claude Code ou Codex déjà connecté. Dans PowerShell, depuis un dossier au chemin court comme `C:\dev` :

```powershell
git clone --depth 1 --no-checkout https://github.com/Melvynx/t3code-custom t3code-melvyn
cd t3code-melvyn
git sparse-checkout set --no-cone "/*" "!/.repos/"
git checkout melvyn
node melvyn/install-windows.mjs
```

L'app arrive dans le menu Démarrer sous « T3 Code Melvyn ».

### Sur Linux

L'installateur ne marche pas. Tu peux importer [le thème](../melvyn/themes/claude-code.json) dans le T3 Code officiel avec Settings → Appearance → Add theme.

## Licence

MIT, comme [T3 Code](../README.md), créé par T3 Tools Inc. Ce repo est une version personnelle, sans lien officiel avec eux.
