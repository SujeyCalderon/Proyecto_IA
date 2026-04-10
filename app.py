import os
import pandas as pd
from flask import Flask, render_template, request, jsonify
from genetic_algorithm import AlgoritmoGenetico

app = Flask(__name__)

# Evita caché del navegador
@app.after_request
def add_header(response):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')

# Carga de archivos CSV
def cargar_datos_csv():
    df_irradiancia = pd.read_csv(os.path.join(DATA_DIR, 'irradiancia.csv'))
    df_paneles = pd.read_csv(os.path.join(DATA_DIR, 'paneles.csv'))
    df_techos = pd.read_csv(os.path.join(DATA_DIR, 'techos.csv'))
    df_obstaculos = pd.read_csv(os.path.join(DATA_DIR, 'obstaculos.csv'))
    
    datos_irr = list(zip(
        df_irradiancia['dia'].astype(int).values,
        df_irradiancia['irradiancia'].astype(float).values
    ))
    
    return {
        'irradiancia': datos_irr,
        'paneles': df_paneles,
        'techos': df_techos,
        'obstaculos': df_obstaculos
    }

DATOS = cargar_datos_csv()

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/config', methods=['GET'])
def get_config():
    """Catálogos de paneles, techos y obstáculos."""
    return jsonify({
        'paneles': DATOS['paneles'].to_dict(orient='records'),
        'techos': DATOS['techos'].to_dict(orient='records'),
        'obstaculos': DATOS['obstaculos'].to_dict(orient='records')
    })

@app.route('/api/optimize', methods=['POST'])
def optimize():
    """Ejecuta el Algoritmo Genético."""
    params = request.json
    print(f"Recibida petición de optimización: {params}")
    
    try:
        area_techo = float(params.get('area_techo', 80))
        resistencia = float(params.get('resistencia', 150))
        techo_ancho = float(params.get('techo_ancho', 8))
        techo_largo = float(params.get('techo_largo', 10))
        
        latitud = float(params.get('latitud', 20.0))
        dia_inicio = int(params.get('dia_inicio', 1))
        dia_fin = int(params.get('dia_fin', 365))
        periodo = (dia_inicio, dia_fin)
        escenario = float(params.get('escenario', 1.0))
        
        tam_poblacion = int(params.get('poblacion', 60))
        generaciones = int(params.get('generaciones', 50))
        prob_cruce = float(params.get('prob_cruce', 0.85))
        prob_mutacion = float(params.get('prob_mutacion', 0.15))
        pesos = params.get('pesos', [0.40, 0.25, 0.15, 0.20])
        
        ag = AlgoritmoGenetico(
            datos_irradiancia=DATOS['irradiancia'],
            catalogo_paneles=DATOS['paneles'],
            obstaculos=DATOS['obstaculos'],
            area_techo=area_techo,
            resistencia_techo=resistencia,
            techo_ancho=techo_ancho,
            techo_largo=techo_largo,
            latitud=latitud,
            periodo=periodo,
            escenario_climatico=escenario,
            tam_poblacion=tam_poblacion,
            generaciones=generaciones,
            prob_cruce=prob_cruce,
            prob_mutacion=prob_mutacion,
            pesos=tuple(pesos)
        )
        
        mejores = ag.ejecutar()
        
        # Formatear resultados para el frontend
        resultados = []
        for ind in mejores:
            panel = DATOS['paneles'].iloc[ind.indice_panel]
            resultados.append({
                'fitness': float(ind.fitness),
                'energia': float(ind.energia),
                'sombra': float(ind.sombra),
                'carga': float(ind.carga),
                'uso_area': float(ind.uso_area),
                'theta': float(ind.theta),
                'phi': float(ind.phi),
                'd_filas': float(ind.d_filas),
                'n_filas': int(ind.n_filas),
                'n_columnas': int(ind.n_columnas),
                'panel_modelo': panel['modelo'],
                'panel_ancho': float(panel['ancho']),
                'panel_alto': float(panel['alto'])
            })
            
        return jsonify({
            'success': True,
            'mejores': resultados,
            'historial_fitness': [float(f) for f in ag.historial_fitness],
            'historial_promedio': [float(f) for f in ag.historial_promedio],
            'historial_peor': [float(f) for f in ag.historial_peor],
            'historial_energia': [float(f) for f in ag.historial_energia],
            'historial_sombra': [float(f) for f in ag.historial_sombra],
            'historial_carga': [float(f) for f in ag.historial_carga],
            'historial_area': [float(f) for f in ag.historial_area],
            # Historial para animación y tablas
            'historial_mejores': [{
                'fitness': float(ind.fitness),
                'theta': float(ind.theta),
                'phi': float(ind.phi),
                'd_filas': float(ind.d_filas),
                'n_filas': int(ind.n_filas),
                'n_columnas': int(ind.n_columnas),
                'energia': float(ind.energia),
                'sombra': float(ind.sombra),
                'carga': float(ind.carga),
                'uso_area': float(ind.uso_area)
            } for ind in ag.historial_mejores]
        })
        
    except Exception as e:
        return jsonify({
            'success': False,
            'error': str(e)
        }), 400

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)
