from app import app

# Punto de entrada de la aplicación
def main():
    print("Iniciando SolarOpt Web en http://localhost:5000")
    app.run(debug=True, host='0.0.0.0', port=5000)

if __name__ == "__main__":
    main()
