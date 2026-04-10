import random
import math
import numpy as np
import pandas as pd
from solar_calculations import (
    energia_anual, calcular_factor_sombra,
    carga_estructural, aprovechamiento_area,
    calcular_area_ocupada, validar_configuracion
)


class Individuo:
    """Representa una configuración de paneles solares."""

    def __init__(self, theta, phi, d_filas, n_filas, n_columnas, indice_panel):
        self.theta = theta
        self.phi = phi
        self.d_filas = d_filas
        self.n_filas = int(n_filas)
        self.n_columnas = int(n_columnas)
        self.indice_panel = int(indice_panel)
        self.fitness = 0.0
        self.energia = 0.0
        self.sombra = 0.0
        self.carga = 0.0
        self.uso_area = 0.0

    def genes(self):
        return [self.theta, self.phi, self.d_filas,
                self.n_filas, self.n_columnas, self.indice_panel]

    def clonar(self):
        """Crea una copia profunda del individuo."""
        nuevo = Individuo(self.theta, self.phi, self.d_filas,
                          self.n_filas, self.n_columnas, self.indice_panel)
        nuevo.fitness = self.fitness
        nuevo.energia = self.energia
        nuevo.sombra = self.sombra
        nuevo.carga = self.carga
        nuevo.uso_area = self.uso_area
        return nuevo

    def distancia(self, otro):
        """Calcula distancia normalizada entre dos individuos."""
        d = 0.0
        d += ((self.theta - otro.theta) / 60.0) ** 2
        d += ((self.phi - otro.phi) / 180.0) ** 2
        d += ((self.d_filas - otro.d_filas) / 2.7) ** 2
        d += ((self.n_filas - otro.n_filas) / 10.0) ** 2
        d += (1.5 if self.indice_panel != otro.indice_panel else 0.0)
        return math.sqrt(d)

    def __repr__(self):
        return (f"Ind(θ={self.theta:.1f}°, φ={self.phi:.1f}°, d={self.d_filas:.2f}m, "
                f"filas={self.n_filas}, cols={self.n_columnas}, panel={self.indice_panel}, "
                f"fit={self.fitness:.4f})")


class AlgoritmoGenetico:
    """Algoritmo Genético con preservación de diversidad."""

    def __init__(self, datos_irradiancia, catalogo_paneles, obstaculos,
                 area_techo, resistencia_techo, techo_ancho, techo_largo,
                 latitud, periodo=None, escenario_climatico=1.0,
                 tam_poblacion=50, generaciones=100,
                 prob_cruce=0.85, prob_mutacion=0.15,
                 pesos=(0.40, 0.25, 0.15, 0.20)):
        self.datos_irradiancia = datos_irradiancia
        self.catalogo_paneles = catalogo_paneles
        self.obstaculos = obstaculos
        self.area_techo = area_techo
        self.resistencia_techo = resistencia_techo
        self.techo_ancho = techo_ancho
        self.techo_largo = techo_largo
        self.latitud = latitud
        self.periodo = periodo
        self.escenario_climatico = escenario_climatico
        self.tam_poblacion = tam_poblacion
        self.generaciones = generaciones
        self.prob_cruce = prob_cruce
        self.prob_mutacion_base = prob_mutacion
        self.prob_mutacion = prob_mutacion
        self.w1, self.w2, self.w3, self.w4 = pesos

        self.n_paneles_catalogo = len(catalogo_paneles)
        self.poblacion = []
        self.historial_fitness = []
        self.historial_promedio = []
        self.mejor_historico = None
        self.archivo_mejores = []

        # Valores para normalización dinámica
        self.e_max = 1.0
        self.s_max = 100.0
        self.c_max = resistencia_techo
        self.a_max = 100.0

        self._calcular_limites()

    def _calcular_limites(self):
        """Calcula los límites para n_filas y n_columnas basados en el techo."""
        panel_min_ancho = self.catalogo_paneles['ancho'].min()
        panel_min_alto = self.catalogo_paneles['alto'].min()
        self.max_filas = max(1, int(self.techo_largo / (panel_min_alto * 0.5)))
        self.max_columnas = max(1, int(self.techo_ancho / panel_min_ancho))
        self.max_filas = min(self.max_filas, 20)
        self.max_columnas = min(self.max_columnas, 20)

    def crear_individuo_aleatorio(self):
        """Genera un individuo aleatorio dentro de los límites."""
        theta = random.uniform(0, 60)
        phi = random.uniform(90, 270)
        d_filas = random.uniform(0.3, 3.0)
        n_filas = random.randint(1, self.max_filas)
        n_columnas = random.randint(1, self.max_columnas)
        indice_panel = random.randint(0, self.n_paneles_catalogo - 1)
        return Individuo(theta, phi, d_filas, n_filas, n_columnas, indice_panel)

    def inicializar_poblacion(self):
        """Crea la población inicial con semillas inteligentes + aleatorios."""
        self.poblacion = []

        # Semillas inteligentes: ángulo ≈ latitud, orientación sur
        for panel_idx in range(min(3, self.n_paneles_catalogo)):
            semilla = Individuo(
                theta=abs(self.latitud) + random.gauss(0, 3),
                phi=180.0 + random.gauss(0, 5),
                d_filas=random.uniform(0.5, 2.0),
                n_filas=random.randint(2, max(2, self.max_filas // 2)),
                n_columnas=random.randint(2, max(2, self.max_columnas)),
                indice_panel=panel_idx
            )
            self.poblacion.append(self._reparar_individuo(semilla))

        while len(self.poblacion) < self.tam_poblacion:
            self.poblacion.append(self.crear_individuo_aleatorio())

    def evaluar_individuo(self, ind):
        """Evalúa el fitness de un individuo."""
        panel = self.catalogo_paneles.iloc[ind.indice_panel]
        n_paneles = ind.n_filas * ind.n_columnas
        area_panel = panel['area']
        area_paneles_total = n_paneles * area_panel

        es_valido = validar_configuracion(
            ind.n_filas, ind.n_columnas, panel['ancho'], panel['alto'],
            ind.d_filas, ind.theta, self.techo_ancho, self.techo_largo
        )

        if not es_valido:
            ind.fitness = 0.0
            ind.energia = 0
            ind.sombra = 100
            ind.carga = 999
            ind.uso_area = 0
            return

        e_real = energia_anual(
            self.datos_irradiancia, area_paneles_total,
            panel['eficiencia'], ind.theta, ind.phi,
            self.latitud, self.periodo
        ) * self.escenario_climatico

        factor_sombra = calcular_factor_sombra(
            ind.theta, ind.phi, ind.d_filas, ind.n_filas, ind.n_columnas,
            panel['alto'], self.obstaculos, self.latitud,
            self.techo_ancho, self.techo_largo
        )

        e_real *= (1.0 - factor_sombra)
        p_sombra = factor_sombra * 100

        area_ocup = calcular_area_ocupada(
            ind.n_filas, ind.n_columnas, panel['ancho'], panel['alto'],
            ind.d_filas, ind.theta
        )
        c_estruc = carga_estructural(n_paneles, panel['peso'], area_ocup)
        a_uso = aprovechamiento_area(area_paneles_total, self.area_techo)

        ind.energia = e_real
        ind.sombra = p_sombra
        ind.carga = c_estruc
        ind.uso_area = a_uso

        # Ajustar métricas entre 0 y 1 para combinarlas con sus pesos
        e_norm = min(1.0, e_real / max(self.e_max, 1.0))
        s_norm = min(1.0, p_sombra / max(self.s_max, 0.1))
        c_norm = min(1.0, c_estruc / max(self.c_max, 0.1))
        a_norm = min(1.0, a_uso / max(self.a_max, 0.1))

        # Cálculo de Fitness Base
        # Calcular aptitud sumando métricas según su importancia
        fitness_base = (self.w1 * e_norm +
                        self.w2 * (1.0 - s_norm) +
                        self.w3 * (1.0 - c_norm) +
                        self.w4 * a_norm)

        # Penalizar fuertemente si el diseño excede la resistencia del techo
        factor_penalizacion = 1.0
        if c_estruc > self.resistencia_techo:
            sobrecarga = (c_estruc / self.resistencia_techo) - 1.0
            factor_penalizacion = max(0.0, 1.0 - (sobrecarga * 5.0))

        ind.fitness = max(0.0, fitness_base * factor_penalizacion)

    def evaluar_poblacion(self):
        """Evalúa todos los individuos y actualiza normales dinámicas."""
        for ind in self.poblacion:
            self.evaluar_individuo(ind)
        
        validos = [i for i in self.poblacion if i.fitness >= 0]
        if validos:
            self.e_max = max(self.e_max, max(i.energia for i in validos))
            self.s_max = max(self.s_max, max(i.sombra for i in validos))
            self.c_max = max(self.c_max, max(i.carga for i in validos))
            self.a_max = max(self.a_max, max(i.uso_area for i in validos))
            
            # Re-normalizar
            for ind in self.poblacion:
                self.evaluar_individuo(ind)

    def seleccion_torneo(self, k=3):
        """Selección por torneo de tamaño k."""
        participantes = random.sample(self.poblacion, min(k, len(self.poblacion)))
        return max(participantes, key=lambda x: x.fitness)

    def cruce_blx_alpha(self, padre1, padre2, alpha=0.5):
        """Cruce BLX-α para variables continuas, uniforme para discretas."""
        if random.random() > self.prob_cruce:
            return padre1.clonar(), padre2.clonar()

        g1 = padre1.genes()
        g2 = padre2.genes()
        h1, h2 = [], []

        for i in range(len(g1)):
            if i < 3:  # Variables continuas: theta, phi, d_filas
                mn = min(g1[i], g2[i])
                mx = max(g1[i], g2[i])
                rango = mx - mn + 1e-6
                low = mn - alpha * rango
                high = mx + alpha * rango
                h1.append(random.uniform(low, high))
                h2.append(random.uniform(low, high))
            else:  # Variables discretas: n_filas, n_cols, indice_panel
                if random.random() < 0.5:
                    h1.append(g1[i])
                    h2.append(g2[i])
                else:
                    h1.append(g2[i])
                    h2.append(g1[i])

        hijo1 = self._reparar_individuo(Individuo(*h1))
        hijo2 = self._reparar_individuo(Individuo(*h2))
        return hijo1, hijo2

    def mutacion(self, ind, fuerza=1.0):
        """
        Mutación multi-gen: cada gen tiene probabilidad independiente de mutar.
        fuerza: multiplicador para la magnitud de mutación.
        """
        mutado = False

        # Cada gen tiene probabilidad independiente
        if random.random() < self.prob_mutacion:
            ind.theta += random.gauss(0, 8 * fuerza)
            mutado = True

        if random.random() < self.prob_mutacion:
            ind.phi += random.gauss(0, 20 * fuerza)
            mutado = True

        if random.random() < self.prob_mutacion:
            ind.d_filas += random.gauss(0, 0.5 * fuerza)
            mutado = True

        if random.random() < self.prob_mutacion:
            delta = random.choice([-2, -1, 1, 2]) if fuerza > 1.5 else random.choice([-1, 1])
            ind.n_filas += delta
            mutado = True

        if random.random() < self.prob_mutacion:
            delta = random.choice([-2, -1, 1, 2]) if fuerza > 1.5 else random.choice([-1, 1])
            ind.n_columnas += delta
            mutado = True

        if random.random() < self.prob_mutacion:
            ind.indice_panel = random.randint(0, self.n_paneles_catalogo - 1)
            mutado = True

        # Mutación fuerte ocasional (reset completo de un gen)
        if random.random() < 0.02 * fuerza:
            gen = random.randint(0, 5)
            if gen == 0:
                ind.theta = random.uniform(0, 60)
            elif gen == 1:
                ind.phi = random.uniform(90, 270)
            elif gen == 2:
                ind.d_filas = random.uniform(0.3, 3.0)
            elif gen == 3:
                ind.n_filas = random.randint(1, self.max_filas)
            elif gen == 4:
                ind.n_columnas = random.randint(1, self.max_columnas)
            elif gen == 5:
                ind.indice_panel = random.randint(0, self.n_paneles_catalogo - 1)

        return self._reparar_individuo(ind)

    def _reparar_individuo(self, ind):
        """Repara un individuo para que esté dentro de los límites."""
        ind.theta = max(0, min(60, ind.theta))
        ind.phi = max(90, min(270, ind.phi))
        ind.d_filas = max(0.3, min(3.0, ind.d_filas))
        ind.n_filas = max(1, min(self.max_filas, int(ind.n_filas)))
        ind.n_columnas = max(1, min(self.max_columnas, int(ind.n_columnas)))
        ind.indice_panel = max(0, min(self.n_paneles_catalogo - 1, int(ind.indice_panel)))
        return ind

    def _calcular_diversidad(self):
        """Calcula la diversidad promedio de la población."""
        if len(self.poblacion) < 2:
            return 0.0
        muestra = random.sample(self.poblacion, min(20, len(self.poblacion)))
        total = 0.0
        n = 0
        for i in range(len(muestra)):
            for j in range(i + 1, len(muestra)):
                total += muestra[i].distancia(muestra[j])
                n += 1
        return total / max(1, n)

    def _archivar_individuo(self, ind):
        """Agrega un individuo al archivo si es suficientemente distinto."""
        dist_min = 0.3
        for archivado in self.archivo_mejores:
            if ind.distancia(archivado) < dist_min:
                if ind.fitness > archivado.fitness:
                    self.archivo_mejores.remove(archivado)
                    self.archivo_mejores.append(ind.clonar())
                return
        self.archivo_mejores.append(ind.clonar())
        # Mantener tamaño del archivo acotado
        if len(self.archivo_mejores) > 20:
            self.archivo_mejores.sort(key=lambda x: x.fitness, reverse=True)
            self.archivo_mejores = self.archivo_mejores[:20]

    def ejecutar(self, callback_progreso=None):
        """Ejecuta el algoritmo genético completo."""
        self.inicializar_poblacion()
        self.evaluar_poblacion()
        self.historial_fitness = []
        self.historial_promedio = []
        self.historial_peor = []
        self.historial_energia = []
        self.historial_sombra = []
        self.historial_carga = []
        self.historial_area = []
        self.mejor_historico = None
        self.archivo_mejores = []

        n_elite = max(2, int(self.tam_poblacion * 0.08))
        n_inmigrantes = max(1, int(self.tam_poblacion * 0.05))

        for gen in range(self.generaciones):
            # Registrar estadísticas
            fitness_vals = [ind.fitness for ind in self.poblacion]
            mejor_fitness = max(fitness_vals)
            promedio_fitness = sum(fitness_vals) / len(fitness_vals)
            peor_fitness = min(fitness_vals)
            self.historial_fitness.append(mejor_fitness)
            self.historial_promedio.append(promedio_fitness)
            self.historial_peor.append(peor_fitness)

            # Actualizar mejor histórico
            mejor_gen = max(self.poblacion, key=lambda x: x.fitness)
            if self.mejor_historico is None or mejor_gen.fitness > self.mejor_historico.fitness:
                self.mejor_historico = mejor_gen.clonar()

            self.historial_energia.append(float(mejor_gen.energia))
            self.historial_sombra.append(float(mejor_gen.sombra))
            self.historial_carga.append(float(mejor_gen.carga))
            self.historial_area.append(float(mejor_gen.uso_area))

            # Archivar buenos individuos para diversidad del top-3
            for ind in sorted(self.poblacion, key=lambda x: x.fitness, reverse=True)[:5]:
                if ind.fitness > 0:
                    self._archivar_individuo(ind)

            # Si los paneles son muy parecidos entre sí, aumentar la exploración
            diversidad = self._calcular_diversidad()
            progreso = gen / max(1, self.generaciones - 1)
            if diversidad < 0.5:
                self.prob_mutacion = min(0.5, self.prob_mutacion_base * 3)
            elif diversidad < 1.0:
                self.prob_mutacion = min(0.35, self.prob_mutacion_base * 2)
            else:
                self.prob_mutacion = self.prob_mutacion_base

            # Fuerza de mutación (más fuerte si poca diversidad)
            fuerza = 1.0 + max(0, (1.0 - diversidad)) * 2.0

            # Guardar a los mejores individuos para no perderlos (Elitismo)
            poblacion_ordenada = sorted(self.poblacion, key=lambda x: x.fitness, reverse=True)
            elite = []
            for ind in poblacion_ordenada:
                if len(elite) >= n_elite:
                    break
                es_distinto = True
                for e in elite:
                    if ind.distancia(e) < 0.2:
                        es_distinto = False
                        break
                if es_distinto:
                    elite.append(ind.clonar())

            # Si no hay suficientes distintos, completar con los mejores
            if len(elite) < n_elite:
                for ind in poblacion_ordenada:
                    if len(elite) >= n_elite:
                        break
                    ya_incluido = any(e is ind or e.distancia(ind) < 0.05 for e in elite)
                    if not ya_incluido:
                        elite.append(ind.clonar())

            nueva_poblacion = list(elite)

            # Inmigrantes aleatorios (para diversidad)
            for _ in range(n_inmigrantes):
                nueva_poblacion.append(self.crear_individuo_aleatorio())

            # Cruzar padres para generar la nueva población
            while len(nueva_poblacion) < self.tam_poblacion:
                padre1 = self.seleccion_torneo()
                padre2 = self.seleccion_torneo()

                # Intentar padres distintos
                intentos = 0
                while padre1.distancia(padre2) < 0.1 and intentos < 3:
                    padre2 = self.seleccion_torneo()
                    intentos += 1

                hijo1, hijo2 = self.cruce_blx_alpha(padre1, padre2)
                hijo1 = self.mutacion(hijo1, fuerza)
                hijo2 = self.mutacion(hijo2, fuerza)
                nueva_poblacion.append(hijo1)
                if len(nueva_poblacion) < self.tam_poblacion:
                    nueva_poblacion.append(hijo2)

            self.poblacion = nueva_poblacion
            self.evaluar_poblacion()

            if callback_progreso:
                callback_progreso(gen + 1, self.generaciones, mejor_fitness, promedio_fitness)

        return self.obtener_mejores(3)

    def obtener_mejores(self, n=3):
        """Retorna los n mejores individuos DISTINTOS usando el archivo."""
        # Combinar población actual + archivo
        candidatos = []
        for ind in self.poblacion:
            candidatos.append(ind.clonar())
        for ind in self.archivo_mejores:
            candidatos.append(ind.clonar())
        if self.mejor_historico:
            candidatos.append(self.mejor_historico.clonar())

        candidatos.sort(key=lambda x: x.fitness, reverse=True)

        # Seleccionar los n mejores DISTINTOS
        mejores = []
        dist_min = 0.15

        for ind in candidatos:
            if ind.fitness <= 0:
                continue
            es_distinto = True
            for m in mejores:
                if ind.distancia(m) < dist_min:
                    es_distinto = False
                    break
            if es_distinto:
                mejores.append(ind)
            if len(mejores) >= n:
                break

        # Si no alcanzamos n distintos, relajar criterio
        if len(mejores) < n:
            for ind in candidatos:
                if len(mejores) >= n:
                    break
                if ind not in mejores and ind.fitness > 0:
                    mejores.append(ind)

        return mejores[:n]

    def obtener_info_panel(self, indice):
        """Retorna la información del panel por índice."""
        return self.catalogo_paneles.iloc[indice]
