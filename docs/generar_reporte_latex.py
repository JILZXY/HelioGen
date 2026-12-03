"""Genera figuras y tablas LaTeX a partir de ejecuciones persistidas, sin optimizar."""
from pathlib import Path
import ast
import csv
import hashlib
import json
import math

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Polygon as Patch
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/2026_C3_FIA_AG'
FIG = OUT / 'imagenes/resultados'
GEN = OUT / 'generados'
FIG.mkdir(parents=True, exist_ok=True)
GEN.mkdir(exist_ok=True)
PRIMARY = ['clinica-suchiapa-real', 'clinica-tonala-real', 'clinica-ocosingo-real']
MONTH = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
COL = ['#0d21a1', '#c08a08', '#177e89']
plt.rcParams.update({'font.size': 9, 'axes.spines.top': False, 'axes.spines.right': False, 'savefig.bbox': 'tight'})

def load(p):
    return json.loads(p.read_text(encoding='utf-8'))

def tex(s):
    return str(s).replace('\\', '/').replace('_', r'\_').replace('&', r'\&').replace('%', r'\%').replace('#', r'\#')

def f(x, n=2):
    return f'{x:,.{n}f}'

def save(name):
    plt.savefig(FIG / (name + '.pdf'))
    plt.savefig(FIG / (name + '.png'), dpi=160)
    plt.close()

def local(points, site):
    return np.array([[(lon-site['lon0'])*111320*math.cos(math.radians(site['lat0'])), (lat-site['lat0'])*111320] for lat,lon in points])

def panel_points(g, models, s, origin):
    model=models[g['m_i']]
    cx=origin[0]+(g['c_i']+.5)*s
    cy=origin[1]+(g['f_i']+.5)*s
    a=math.radians(g['phi_i'])
    l=model['largo_mm']/1000*math.cos(math.radians(g['theta_i']))/2
    w=model['ancho_mm']/2000
    u=np.array([math.sin(a),math.cos(a)])
    v=np.array([math.cos(a),-math.sin(a)])
    return np.array([np.array([cx,cy])+sx*l*u+sy*w*v for sx,sy in [(-1,-1),(1,-1),(1,1),(-1,1)]])

def main():
    catalog=load(ROOT/'data/catalogo.json')['catalogo']
    models={m['id']:m for m in catalog}
    dirs=[ROOT/'data/escenarios'/sid for sid in PRIMARY]
    dirs+=sorted((ROOT/'data/escenarios').glob('prueba-rural-*'))
    cases=[]
    manifest=[]
    for folder in dirs:
        records=[(load(p),p) for p in (folder/'ejecuciones').glob('*.json')]
        candidates=[(r,p) for r,p in records if r.get('estado')=='completado' and r.get('frente_pareto') and r.get('historial')]
        run,path=max(candidates,key=lambda rp:rp[0].get('fecha_fin') or '')
        sc=load(folder/'escenario.json')
        series=load(folder/'serie_meteorologica.json')
        front=run['frente_pareto']
        alternatives=[min(front,key=lambda x:(x['C'],-x['E'],x['A'])),max(front,key=lambda x:(x['E'],-x['C'],-x['A'])),min(front,key=lambda x:(x['A'],x['C'],-x['E']))]
        case={'id':folder.name,'sc':sc,'run':run,'path':path,'alt':alternatives}
        cases.append(case)
        manifest.append({'escenario':folder.name,'corrida':run['id'],'ruta':str(path.relative_to(ROOT)),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'horas':len(series['horas']),'parametros':run['parametros_usados'],'semilla':run['semilla']})
    (GEN/'fuentes-ejecuciones.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    primary=[]
    appendix=[]
    summary=[]
    fitness_rows=[]
    for idx,case in enumerate(cases):
        sc,r,alts=case['sc'],case['run'],case['alt']
        name=sc['sitio']['nombre']
        sid=case['id']
        cheapest=alts[0]
        summary.append([sid,r['id'],*[cheapest[k] for k in ('N','C','E','A','R_peor','mes_peor','L_sh')],r['metricas']['tiempo_total_s']])
        if idx>=3:
            continue
        label=['Suchiapa','Tonalá','Ocosingo'][idx]
        hist=r['historial']
        gen=[h['generacion'] for h in hist]
        fig,axes=plt.subplots(2,2,figsize=(10,6),layout='constrained')
        for ax,key,title,color in zip(axes.flat,['C_min','E_max','A_min','proporcion_factibles'],['Costo mínimo (MXN)','Producción máxima (kWh/año)','Área mínima (m²)','Población factible (%)'],COL+['#727c89']):
            y=[(h.get('mejores_objetivos')or{}).get(key,np.nan) if key!='proporcion_factibles' else 100*h[key] for h in hist]
            ax.plot(gen,y,color=color,lw=1.6)
            ax.set(title=title,xlabel='Generación')
            ax.grid(alpha=.2)
            if key=='proporcion_factibles': ax.set_ylim(0,105)
        save(sid+'-evolucion')
        refs={k:max([p[k] for h in hist for p in h.get('frente_objetivos',[])]+[(h.get('promedio_objetivos')or{}).get(k+'_prom',0) for h in hist]+[1e-9]) for k in ['C','E','A']}
        fig,axes=plt.subplots(1,3,figsize=(11,3.1),layout='constrained')
        for k,ax in zip(['C','E','A'],axes):
            lo=[]; mean=[]; hi=[]
            for h in hist:
                vals=[p[k]/refs[k] if k=='E' else 1-p[k]/refs[k] for p in h.get('frente_objetivos',[])]
                q=h['proporcion_factibles']
                vals=np.clip(vals,0,1)*q
                a,b,c=(float(np.min(vals)),float(np.mean(vals)),float(np.max(vals))) if len(vals) else (np.nan,np.nan,np.nan)
                lo.append(a);mean.append(b);hi.append(c)
                fitness_rows.append([sid,h['generacion'],k,refs[k],q,a,b,c])
            ax.plot(gen,hi,color=COL[0],label='Máxima')
            ax.plot(gen,mean,color=COL[1],label='Promedio')
            ax.plot(gen,lo,color=COL[2],label='Mínima')
            ax.set(title='Aptitud por '+{'C':'costo','E':'producción','A':'área'}[k],xlabel='Generación',ylim=(0,1.03))
            ax.grid(alpha=.2)
        axes[0].legend(fontsize=7)
        save(sid+'-aptitud')
        fig,ax=plt.subplots(figsize=(7,4.3),layout='constrained')
        front=r['frente_pareto']
        pts=ax.scatter([p['C'] for p in front],[p['E'] for p in front],c=[p['A'] for p in front],cmap='viridis',s=36,edgecolors='white',linewidths=.3)
        for j,(alt,text) in enumerate(zip(alts,['Menor costo','Mayor producción','Menor área'])):
            ax.scatter(alt['C'],alt['E'],marker=['s','^','D'][j],s=90,facecolors='none',edgecolors=COL[j],label=text)
        fig.colorbar(pts,ax=ax,label='Área (m²)')
        ax.set(xlabel='Costo (MXN)',ylabel='Producción anual (kWh/año)')
        ax.grid(alpha=.2);ax.legend(fontsize=7)
        save(sid+'-pareto')
        allpoints=[local(z['poligono_latlon'],sc['sitio']) for z in sc['zona_terreno']]
        origin=np.vstack(allpoints).min(axis=0)
        fig,axes=plt.subplots(1,3,figsize=(11,4),layout='constrained')
        for ax,alt,title in zip(axes,alts,['Menor costo','Mayor producción','Menor área']):
            for zone,points in zip(sc['zona_terreno'],allpoints):
                ax.add_patch(Patch(points,facecolor={'permitida':'#e1eadf','condicionada':'#f0e2c6','prohibida':'#e4bdc2'}.get(zone['clase'],'#ddd'),edgecolor='#738173',alpha=.8))
            for ob in sc['obstaculo']:
                ax.add_patch(Patch(local(ob['poligono_latlon'],sc['sitio']),facecolor='#707982',edgecolor='#343c45',hatch='//'))
            for n,g in enumerate(alt['paneles_activos'],1):
                points=panel_points(g,models,sc['escenario']['celda_m'],origin)
                ax.add_patch(Patch(points,facecolor='#216aaf',edgecolor='#011638',lw=.6))
                center=points.mean(axis=0);ax.text(*center,str(n),ha='center',va='center',fontsize=5,color='white')
            ax.autoscale_view(); ax.set_aspect('equal');ax.set(title=title+'\nN = '+str(alt['N']),xlabel='Este local (m)',ylabel='Norte local (m)'); ax.grid(alpha=.15)
        save(sid+'-planos')
        fig,ax=plt.subplots(figsize=(8,3.2),layout='constrained')
        for j,alt in enumerate(alts):ax.plot(range(1,13),[alt['E_m'][str(m)] for m in range(1,13)],color=COL[j],marker='.',label=['Menor costo','Mayor producción','Menor área'][j])
        ax.plot(range(1,13),[alts[0]['D_m'][str(m)] for m in range(1,13)],'k--',label='Demanda')
        ax.set(xlabel='Mes',ylabel='Energía (kWh/mes)',xticks=range(1,13));ax.legend(ncol=2,fontsize=7);ax.grid(alpha=.2)
        save(sid+'-mensual')
        m=r['metricas'];h=hist[0]
        text=rf'\subsection{{{label}}}\label{{caso:{idx+1}}}'+'\n'
        text+=f"El sitio corresponde a {tex(name)}, en las coordenadas {sc['sitio']['latitud']:.5f}, {sc['sitio']['longitud']:.5f}. La demanda aproximada es de {sc['perfil_demanda']['D_dia_kWh_dia']:.1f} kWh/día. "
        text+=["El terreno definido es un patio de 12 por 9 m, con una cisterna excluida y un tanque de 6 m de altura en el borde sur.","El patio definido mide 15 por 10 m; una franja norte se reserva para acceso y un árbol de 5 m en el suroeste introduce sombreado.","El predio definido mide 9 por 8 m y contiene una bodega excluida de 3 por 2.5 m; un edificio de 8 m al sur introduce obstrucción solar."][idx]
        text+=f" Son aproximaciones teóricas del terreno y de las cargas. La serie de 2025 contiene {manifest[idx]['horas']:,} intervalos horarios.\n\n"
        text+=f"La ejecución de {label}, fechada {r.get('fecha_inicio','')[:10]}, usó cantidad variable y semilla {r['semilla']}. Completó {len(hist)} generaciones en {m['tiempo_total_s']:.2f} s, con {m['evaluaciones_unicas']:,} evaluaciones únicas. El frente final contiene {len(front)} configuraciones. La fracción factible pasó de {h['proporcion_factibles']*100:.1f}\\% en la primera generación registrada a {m['proporcion_factibles_final']*100:.1f}\\%. No se activó la parada por estancamiento antes del límite.\n\n"
        text+=r'\begin{table}[htbp]\centering\small\begin{tabularx}{\textwidth}{lrrr}\hline Indicador & Menor costo & Mayor producción & Menor área \\ \hline'+'\n'
        for key,title,n in [('N','Paneles',0),('C','Costo (MXN)',2),('E','Producción (kWh/año)',1),('A','Área (m$^2$)',2),('R_peor','Cobertura mínima',3),('L_sh','Pérdida por sombra (\\%)',2)]:
            text+=title+' & '+' & '.join(f(a[key],n) for a in alts)+r' \\'+'\n'
        text+='Mes limitante & '+' & '.join(MONTH[a['mes_peor']] for a in alts)+r' \\ \hline'+'\n'+rf'\end{{tabularx}}\caption{{Alternativas representativas del frente de {label}.}}\label{{tab:{sid}}}\end{{table}}'+'\n'
        for suffix,caption in [('pareto','Frente no dominado y alternativas señaladas'),('planos','Distribución de paneles, zonas y obstáculos en coordenadas locales'),('mensual','Producción y demanda mensual de las tres alternativas'),('evolucion','Evolución de los objetivos y la factibilidad'),('aptitud','Aptitudes escalares derivadas del frente por generación')]:
            text+=rf'\begin{{figure}}[htbp]\centering\includegraphics[width=\textwidth]{{imagenes/resultados/{sid}-{suffix}.pdf}}\caption{{{caption} en {label}. Elaboración propia a partir de la corrida guardada.}}\end{{figure}}'+'\n'
        text+=f"Las referencias fijas para las aptitudes de esta corrida son $C_{{ref}}={refs['C']:.2f}$ MXN, $E_{{ref}}={refs['E']:.2f}$ kWh/año y $A_{{ref}}={refs['A']:.2f}$ m$^2$. Se calcularon una vez sobre el historial completo, según el procedimiento del apartado de aptitud derivada.\n\n"
        text+=f"La alternativa de menor costo cubre el mes limitante con razón {cheapest['R_peor']:.3f}; su excedente mínimo es {(cheapest['R_peor']-1)*100:.1f}\\%. Pasar a la alternativa de mayor producción incrementa el costo en {alts[1]['C']-cheapest['C']:.2f} MXN y la producción anual en {alts[1]['E']-cheapest['E']:.1f} kWh. La alternativa de menor área ocupa {alts[2]['A']:.2f} m$^2$, frente a {cheapest['A']:.2f} m$^2$ de la opción económica. Estas diferencias expresan el intercambio entre objetivos dentro del frente encontrado.\n\\clearpage\n"
        primary.append(text)
        appendix.append(rf'\section{{Detalle de alternativas: {label}}}'+'\n')
        for j,alt in enumerate(alts):
            appendix.append(rf"\subsection{{{['Menor costo','Mayor producción','Menor área'][j]}}}"+'\n')
            appendix.append(r'\begin{longtable}{rrrrrl}\hline Panel & $x$ (m) & $y$ (m) & $\varphi$ & $\theta$ & Modelo \\ \hline\endhead'+'\n')
            for n,g in enumerate(alt['paneles_activos'],1):
                x=origin[0]+(g['c_i']+.5)*sc['escenario']['celda_m'];y=origin[1]+(g['f_i']+.5)*sc['escenario']['celda_m']
                appendix.append(f"{n} & {x:.2f} & {y:.2f} & {g['phi_i']} & {g['theta_i']} & "+tex(g['m_i'])+r' \\'+'\n')
            appendix.append(r'\hline\end{longtable}'+'\n')
            cost=alt['desglose_costo']
            appendix.append('Desglose de costo (MXN): '+', '.join(tex(k)+': '+f(v) for k,v in cost.items())+'.\n\n')
    (GEN/'casos-principales.tex').write_text(''.join(primary),encoding='utf-8')
    (GEN/'detalle-paneles.tex').write_text(''.join(appendix).rstrip()+'\n',encoding='utf-8')
    text=r'\begin{longtable}{lrrrrr}\hline Alternativa & $N$ & $C$ (MXN) & $E$ (kWh/año) & $A$ (m$^2$) & $R_{peor}$ \\ \hline\endhead'+'\n'
    for case in cases[3:]:
        a=case['alt'][0];sc=case['sc']
        short=sc['sitio']['nombre'].replace('Centro de Salud Rural ','').replace('Unidad Médica Rural ','')
        text+=r'\multicolumn{6}{p{13cm}}{\textbf{'+tex(short)+r'}} \\'+'\n'
        for a,title in zip(case['alt'],['Menor costo','Mayor producción','Menor área']):
            text+=title+f" & {a['N']} & {f(a['C'],0)} & {f(a['E'],0)} & {f(a['A'])} & {f(a['R_peor'],3)}"+r' \\'+'\n'
    text+=r'\hline\caption{Tres alternativas por prueba complementaria; cifras monetarias y de energía redondeadas.}\end{longtable}'+'\n'
    text+=r'\begin{longtable}{p{4cm}rrrr}\hline Estado & $L_{sh}$ (\%) & Tiempo (s) & Factibilidad inicial & Frente \\ \hline\endhead'+'\n'
    for case in cases[3:]:
        r=case['run'];a=case['alt'][0]
        state=case['id'].split('-')[2].capitalize()
        text+=f"{state} & {f(a['L_sh'])} & {f(r['metricas']['tiempo_total_s'])} & {r['historial'][0]['proporcion_factibles']*100:.1f}\\% & {len(r['frente_pareto'])}"+r' \\'+'\n'
    text+=r'\hline\caption{Indicadores de las siete pruebas complementarias.}\end{longtable}'+'\n'
    (GEN/'casos-complementarios.tex').write_text(text,encoding='utf-8')
    rows=[]
    for case in cases:
        site=case['sc']['sitio'];rows.append(tex(case['id'])+' & '+tex(case['run']['id'])+r' \\'+'\n')
    (GEN/'trazabilidad.tex').write_text(r'\begin{longtable}{p{9cm}l}\hline Escenario & Corrida \\ \hline\endhead'+'\n'+''.join(rows)+r'\hline\end{longtable}',encoding='utf-8')
    with (GEN/'resumen-corridas.csv').open('w',encoding='utf-8-sig',newline='') as stream:
        w=csv.writer(stream);w.writerow(['escenario','corrida','N','C','E','A','R_peor','mes_peor','L_sh','tiempo_s']);w.writerows(summary)
    with (GEN/'aptitudes-derivadas.csv').open('w',encoding='utf-8-sig',newline='') as stream:
        w=csv.writer(stream);w.writerow(['escenario','generacion','objetivo','referencia','proporcion_factibles','minima_frente','promedio_frente','maxima_frente']);w.writerows(fitness_rows)
    # Copias de funciones reales para listados autocontenidos.
    selections={
      'evaluacion':('heliogen/evolutivo/operadores.py','ProblemaHelioGen','_evaluate'),
      'inicializacion':('heliogen/evolutivo/operadores.py','InicializacionHelioGen','_do'),
      'torneo':('heliogen/evolutivo/operadores.py',None,'_clave_torneo'),
      'cruza':('heliogen/evolutivo/operadores.py','CrucePorPanel','_do'),
      'mutacion':('heliogen/evolutivo/operadores.py','MutacionHelioGen','_do'),
      'poda':('heliogen/evolutivo/nsga2.py',None,'_extraer_frente_pareto'),
      'area':('heliogen/evaluacion/geometria.py',None,'calcular_area_ocupada')}
    for key,(source,cls,fn) in selections.items():
        src=(ROOT/source).read_text(encoding='utf-8');tree=ast.parse(src)
        scope=next(n for n in tree.body if isinstance(n,ast.ClassDef) and n.name==cls).body if cls else tree.body
        node=next(n for n in scope if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name==fn)
        body='\n'.join(src.splitlines()[node.lineno-1:node.end_lineno])
        # Comentarios y cadenas con caracteres ASCII para listings con pdfLaTeX.
        import unicodedata
        body=unicodedata.normalize('NFKD',body).encode('ascii','ignore').decode()
        (GEN/(key+'.py')).write_text(body+'\n',encoding='utf-8')
    print('Generados: 10 casos; 15 figuras PDF/PNG; inventario de paneles, tablas y aptitudes.')
    print('\n'.join(f"{c['id']} {c['run']['id']} N={c['alt'][0]['N']} C={c['alt'][0]['C']:.2f}" for c in cases))

if __name__=='__main__': main()
