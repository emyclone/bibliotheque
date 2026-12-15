#!/bin/sh
# copie l'appli dans le site de test, en gardant le faux Firebase
cd /home/claude/test
for f in ${SRC:-/home/claude/livres}/*; do case "$(basename $f)" in firebase.js|*.md) ;; *) cp -r "$f" site/ ;; esac; done
cp fbmock.js site/firebase.js; cp testconfig.js site/firebase-config.js
