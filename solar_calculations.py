import numpy as np


def declinacion_solar(dia):
    """δ = 23.45 * sin(360/365 * (284 + d)) en grados."""
    gamma_rad = np.radians((360.0 / 365.0) * (284.0 + dia))
    return 23.45 * np.sin(gamma_rad)


def _cos_incidencia_vectorizado(theta, phi, lat, deltas, omegas):
    beta = np.radians(theta)
    gamma = np.radians(phi - 180.0) # 0=Sur
    phi_lat = np.radians(lat)
    delta_rad = np.radians(deltas)
    omega_rad = np.radians(omegas)

    # Fórmula del ángulo de incidencia
    term1 = np.sin(delta_rad) * np.sin(phi_lat) * np.cos(beta)
    term2 = np.sin(delta_rad) * np.cos(phi_lat) * np.sin(beta) * np.cos(gamma)
    term3 = np.cos(delta_rad) * np.cos(phi_lat) * np.cos(beta) * np.cos(omega_rad)
    term4 = np.cos(delta_rad) * np.sin(phi_lat) * np.sin(beta) * np.cos(gamma) * np.cos(omega_rad)
    term5 = np.cos(delta_rad) * np.sin(beta) * np.sin(gamma) * np.sin(omega_rad)

    cos_ti = term1 - term2 + term3 + term4 + term5
    return cos_ti


def energia_anual(datos_irradiancia, area_paneles, eficiencia, 
                  theta, phi, latitud, periodo=None):
    """
    Integración horaria sumando solo cuando el sol está sobre el horizonte.
    """
    if periodo:
        inicio, fin = periodo
        datos = [d for d in datos_irradiancia if inicio <= d[0] <= fin]
    else:
        datos = datos_irradiancia

    if not datos: return 0.0

    dias = np.array([d[0] for d in datos])
    irr_diaria_total = np.array([d[1] for d in datos])
    
    deltas = declinacion_solar(dias)
    eff_dec = eficiencia / 100.0
    lat_r = np.radians(latitud)
    delta_r = np.radians(deltas)

    # 13 puntos de 6am a 6pm (paso 15°)
    omegas = np.linspace(-90, 90, 13) 
    
    capta_panel_total = np.zeros(len(dias))
    capta_horiz_total = np.zeros(len(dias))

    for omega in omegas:
        omega_r = np.radians(omega)
        
        # 1. Cos Cenital (Suelo)
        cos_zen = (np.sin(delta_r) * np.sin(lat_r) + 
                   np.cos(delta_r) * np.cos(lat_r) * np.cos(omega_r))
        
        # 2. Filtrar: Solo si el sol está sobre el horizonte (Daylight)
        es_dia = cos_zen > 0.01 
        
        # 3. Cos Incidencia (Panel)
        cos_inc = _cos_incidencia_vectorizado(theta, phi, latitud, deltas, omega)
        cos_inc_lim = np.maximum(0, cos_inc)
        
        # Sumar solo aportes diurnos
        capta_panel_total[es_dia] += cos_inc_lim[es_dia]
        capta_horiz_total[es_dia] += cos_zen[es_dia]

    # Relación de captación Rb (Evitar división por cero)
    Rb = np.where(capta_horiz_total > 0, capta_panel_total / capta_horiz_total, 1.0)
    
    # Energia = Irr * Rb * Area * Eff
    energia = np.sum(irr_diaria_total * Rb * area_paneles * eff_dec)
    
    return float(energia)


def calcular_factor_sombra(theta, phi, d_filas, n_filas, n_cols, panel_alto, 
                           obstaculos, latitud, techo_ancho, techo_largo):
    """Cálculo simplificado de pérdidas por sombras."""
    alpha_ref = max(10, 90 - abs(latitud) - 20)
    
    h_panel = panel_alto * np.sin(np.radians(theta))
    l_sombra = h_panel / np.tan(np.radians(alpha_ref))
    
    perdida_filas = 0.0
    if d_filas < l_sombra:
        perdida_filas = (l_sombra - d_filas) / max(0.1, l_sombra)
        
    desv_sur = abs(phi - 180) / 180.0
        
    perdida_obs = 0.0
    area_t = techo_ancho * techo_largo
    for _, obs in obstaculos.iterrows():
        a_obs = obs['ancho'] * obs['largo']
        perdida_obs += (a_obs / area_t) * 0.15
        
    return min(1.0, perdida_filas * 0.8 + desv_sur * 0.1 + perdida_obs)


def carga_estructural(n_paneles, peso_panel, area_ocupada):
    if area_ocupada <= 0: return 999.0
    return (n_paneles * peso_panel) / area_ocupada


def aprovechamiento_area(area_paneles, area_techo):
    if area_techo <= 0: return 0.0
    return (area_paneles / area_techo) * 100.0


def calcular_area_ocupada(n_filas, n_cols, panel_ancho, panel_alto, d_filas, theta):
    ancho_t = n_cols * panel_ancho
    proy_a = panel_alto * np.cos(np.radians(theta))
    largo_t = n_filas * proy_a + (n_filas - 1) * d_filas
    return ancho_t * largo_t


def validar_configuracion(n_filas, n_cols, panel_ancho, panel_alto, d_filas, theta, 
                         techo_ancho, techo_largo):
    ancho_t = n_cols * panel_ancho
    proy_a = panel_alto * np.cos(np.radians(theta))
    largo_t = n_filas * proy_a + (n_filas - 1) * d_filas
    return ancho_t <= techo_ancho and largo_t <= techo_largo
