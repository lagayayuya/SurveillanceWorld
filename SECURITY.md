# Sécurité

Vous avez trouvé une faille ? Merci de la signaler **en privé**, pas dans un ticket public.

- De préférence par le signalement privé de GitHub : onglet « Security », puis « Report a
  vulnerability ».
- Sinon, par courriel à l'adresse de contact indiquée sur la page « Mentions légales » du
  site.

Décrivez ce qui est touché, comment le reproduire et l'effet possible. N'accédez pas aux
données d'autres personnes au-delà de ce qui suffit à le montrer, et ne dégradez pas le
service.

## Les clés d'accès de l'équipe

Une administratrice ou un administrateur peut ajouter à son compte une clé d'accès (empreinte,
visage ou code de l'appareil : WebAuthn), dans « réglages », l'écran de ce seul rôle : les relectrices
et relecteurs entrent avec leur mot de passe. Dès la première clé, le mot de passe seul n'ouvre plus
la page d'équipe, ne confirme plus les gestes graves et ne supprime plus le compte. Perdre le rôle
oublie les clés et ferme les sessions. Le site garde la partie publique de la clé, son
compteur, le nom que la personne lui donne et deux jours (ajoutée, utilisée) ; rien de l'appareil,
ni adresse, ni heure.

**Clé perdue.** S'il en reste une autre : entrer avec elle et retirer la perdue. Sinon, sur le
serveur, à côté des autres commandes des comptes :

    python -m lacarte.api.accounts forget-keys PSEUDONYME

Toutes les clés du compte sont oubliées, ses sessions fermées, et le geste noté dans le journal ; le
mot de passe seul suffit de nouveau, jusqu'à la prochaine clé. Si l'appareil a pu être volé, changer
aussi le mot de passe (`reset-password`).

**Mot de passe volé.** « Bon mot de passe, clé absente », dans « dernières entrées », le montre : si
ce n'était pas vous, changez-le.

**Sauvegardes.** Les clés et les dernières entrées sont dans la sauvegarde de chaque nuit et dans
celle d'avant un déploiement. Une restauration qui ramène un compte sans la clé qu'il avait le dit
et le nomme : ce compte s'ouvre avec son mot de passe seul, la clé est à ajouter de nouveau.

## Délais

Le projet est tenu bénévolement : aucun délai de réponse n'est promis, mais chaque
signalement est lu.
