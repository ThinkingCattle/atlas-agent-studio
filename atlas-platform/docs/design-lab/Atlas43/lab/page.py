import subprocess,re
from pathlib import Path
p=Path
body=subprocess.run(['pandoc','-f','gfm','-t','html5','--wrap=none','Atlas-4.3.md'],capture_output=True,check=True,text=True).stdout
intro,body=re.split('(?=<h2)',body,maxsplit=1)
intro=re.sub(r'<h1.*?</h1>','',intro)
nav=['两套思路的取舍','主 Agent 与三工具','业务能力卡','企业对账实例','双本体与图查询','多类 Agent 分工','记忆与自优化','测试与放行','交付与迁移']
body=re.sub(r'<h2[^>]*>([0-9]+)　(.*?)</h2>',r'<h2 id="s\1"><span>\1</span>\2</h2>',body)
body=body.replace('<table>','<div class="tbl" tabindex="0"><table>').replace('</table>','</table></div>')
page=p('design/page.html').read_text()
for k,v in {'BODY':body,'INTRO':intro,'NAV':''.join(f'<a href="#s{i:02d}"><b>{i:02d}</b>{s}</a>' for i,s in enumerate(nav,1)),'REPLAY':p('example/replay.es5.js').read_text(),'ENGINE':p('example/engine.es5.js').read_text(),'LEDGER':p('example/ledger.json').read_text(),'SCENES':p('example/scenarios.json').read_text()}.items():page=page.replace('%%'+k+'%%',v)
assert '%%' not in page and page.count('<h2 id="s')==9
p('Atlas-4.3.html').write_text(page)
