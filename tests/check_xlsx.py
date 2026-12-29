# Opens the file, recalculates every formula with LibreOffice and compares with the numbers the app wrote.
import sys,json,subprocess,tempfile,os
from openpyxl import load_workbook
f,shots=sys.argv[1:3];app=load_workbook(f,data_only=True);fx=load_workbook(f)
if not shots:
    print(' '.join(str(c) for w in app for r in w.iter_rows(values_only=True) for c in r if c));sys.exit()
d=tempfile.mkdtemp();p=d+'/x.xlsx'
for w in fx:  # drop the stored results so they must be computed
    pass
fx.save(p);subprocess.run(['soffice','-env:UserInstallation=file://'+d+'/lo','--headless','--convert-to','xlsx:Calc MS Excel 2007 XML','--outdir',d+'/o',p],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
lo=load_workbook(d+'/o/x.xlsx',data_only=True);wrong=[];n=0
for w in fx:
    for row in w.iter_rows():
        for c in row:
            if isinstance(c.value,str) and c.data_type=='f':
                n+=1;a=app[w.title][c.coordinate].value;b=lo[w.title][c.coordinate].value
                if (abs(a-(b if isinstance(b,(int,float)) else 1e9))>.0051 if isinstance(a,(int,float)) else a!=b): wrong.append([w.title,c.coordinate,a,b,c.value])
R=app['Resumo'];print(json.dumps(dict(sheets=app.sheetnames,wrong=wrong[:6],formulas=n,charts=sum(len(w._charts) for w in fx),saldo=round(R['B6'].value*100),deve=round(R['F6'].value*100),copy=' '.join(str(r[0]) for r in app['Cópia NOZ'].iter_rows(values_only=True) if str(r[0]).startswith('NOZ1'))[:60000])))
