import json,bisect,subprocess
from pathlib import Path
import imageio_ffmpeg
out=Path('/Users/amyzhou/Desktop/Code/studio-feedback-shots/solidcraft-workflow');raw=out/'walkthrough-raw'
frames=[json.loads(x) for x in (raw/'frames.jsonl').read_text().splitlines()];ts=[x['t'] for x in frames]
events={x['name']:x['t'] for x in map(json.loads,(raw/'events.jsonl').read_text().splitlines())}
segments=[(0,8,'Live creation request'),(182,205,'Native tree, thickness and fillet'),(355,365,'Native origin-plane sketch and extrude'),(418,429,'Live follow-up and preserved edits'),(events['source-end']-10,events['source-end'],'Saved script excerpt'),(377,388,'Assembly and mate'),(388,405,'Native drawing')]
lines=[]
for a,b,label in segments:
 for i in range(round((b-a)*10)):
  t=a+i/10;f=frames[max(0,bisect.bisect_right(ts,t)-1)];lines += [f"file '{raw}/{f['n']:06}.jpg'",'duration 0.1']
lines.append(lines[-2]);(raw/'cut.ffconcat').write_text('\n'.join(lines)+'\n');(out/'walkthrough-edit.json').write_text(json.dumps({'capture':'Actual Electron CDP screencast','segments':segments,'native_actions':'Real SolidCraft API commands, automated','agent':'live','failed_attempts_and_waits':'removed','source_excerpt':'live agent read from saved file'},indent=2))
ff=imageio_ffmpeg.get_ffmpeg_exe();subprocess.run([ff,'-y','-hide_banner','-loglevel','error','-f','concat','-safe','0','-i',str(raw/'cut.ffconcat'),'-vf','scale=1440:-2,fps=20','-an','-c:v','libx264','-preset','medium','-b:v','290k','-maxrate','320k','-bufsize','640k','-pix_fmt','yuv420p','-movflags','+faststart',str(out/'walkthrough.mp4')],check=True)
print('bytes',(out/'walkthrough.mp4').stat().st_size)
