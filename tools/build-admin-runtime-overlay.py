"""Overlay compiled Admin classes onto an existing QA JAR, preserving mobile prerequisites.
No credentials, DB access, or compilation. The manifest records every replaced byte.
"""
import argparse, hashlib, json, subprocess, zipfile
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument('--base-ref',default='origin/main'); parser.add_argument('--base-jar',required=True); parser.add_argument('--output',required=True)
a=parser.parse_args(); root=Path(__file__).resolve().parent.parent
base=Path(a.base_jar).resolve(); output=Path(a.output).resolve()
if base==output: raise SystemExit('Output must differ from base artifact')
tracked=subprocess.check_output(['git','diff',a.base_ref,'--name-only'],cwd=root,text=True).splitlines()
untracked=subprocess.check_output(['git','ls-files','--others','--exclude-standard'],cwd=root,text=True).splitlines()
patch={}
for name in sorted(set(tracked+untracked)):
 prefix='services/backend/src/main/java/'
 if name.startswith(prefix) and name.endswith('.java'):
  rel=Path(name[len(prefix):]); folder=root/'services/backend/target/classes'/rel.parent
  files=list(folder.glob(rel.stem+'.class'))+list(folder.glob(rel.stem+'$*.class'))
  if not files: raise SystemExit('Missing compiled class for '+name)
  for f in files: patch['BOOT-INF/classes/'+f.relative_to(root/'services/backend/target/classes').as_posix()]=f.read_bytes()
 elif name.startswith('services/backend/src/main/resources/db/migration/'):
  patch['BOOT-INF/classes/db/migration/'+Path(name).name]=(root/name).read_bytes()
if not patch: raise SystemExit('No Admin patch bytes')
output.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(base) as src, zipfile.ZipFile(output,'w') as dest:
 for item in src.infolist():
  if item.filename not in patch: dest.writestr(item,src.read(item.filename))
 for name,data in patch.items(): dest.writestr(name,data,compress_type=zipfile.ZIP_DEFLATED)
sha=lambda b: hashlib.sha256(b).hexdigest()
manifest={'baseArtifact':str(base),'baseSha256':sha(base.read_bytes()),'output':str(output),'outputSha256':sha(output.read_bytes()),'adminHead':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip(),'dirty':bool(subprocess.check_output(['git','status','--porcelain'],cwd=root,text=True).strip()),'entries':{name:sha(data) for name,data in sorted(patch.items())}}
output.with_suffix('.manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
print(json.dumps({'entries':len(patch),'output':str(output),'sha256':manifest['outputSha256']}))
