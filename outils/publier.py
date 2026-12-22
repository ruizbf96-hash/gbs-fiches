#!/usr/bin/env python3
"""Passe la version TEST validée en version normale (publiée pour tout le monde).

Copie gbs-fiches-test.user.js dans gbs-fiches-auto.user.js en remettant
le nom et les adresses de mise à jour de la version normale. Le numéro de
version reste celui de la version TEST.

Usage (depuis la racine du dépôt) :  python3 outils/publier.py
puis vérifier, committer et pousser.
"""
import pathlib
import re
import subprocess
import sys

RACINE = pathlib.Path(__file__).resolve().parent.parent
TEST = RACINE / 'gbs-fiches-test.user.js'
NORMALE = RACINE / 'gbs-fiches-auto.user.js'
URL = 'https://ruizbf96-hash.github.io/gbs-fiches/'

s = TEST.read_text(encoding='utf-8')
remplacements = [
    ('// @name         Fiches GBS auto TEST', '// @name         Fiches GBS auto (ElsaPro -> GBS)'),
    (f'// @updateURL    {URL}gbs-fiches-test.user.js', f'// @updateURL    {URL}gbs-fiches-auto.user.js'),
    (f'// @downloadURL  {URL}gbs-fiches-test.user.js', f'// @downloadURL  {URL}gbs-fiches-auto.user.js'),
]
for avant, apres in remplacements:
    if s.count(avant) != 1:
        sys.exit(f'En-tête inattendu, rien n\'est modifié : {avant!r}')
    s = s.replace(avant, apres)

version = re.search(r'// @version\s+(\S+)', s).group(1)
NORMALE.write_text(s, encoding='utf-8')
try:
    subprocess.run(['node', '--check', str(NORMALE)], check=True)
except FileNotFoundError:
    pass  # node absent : pas de vérification de syntaxe
print(f'Version normale = version TEST {version}. Vérifiez, puis committez et poussez.')
