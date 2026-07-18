import os
from fastapi import FastAPI
import yfinance as yf
from dotenv import load_dotenv
from sqlalchemy import create_engine, Column, Integer, String, Float
from sqlalchemy.orm import declarative_base, sessionmaker

# 1. O import do CORS que estava a faltar
from fastapi.middleware.cors import CORSMiddleware 

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL")

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

class DailyPrice(Base):
    __tablename__ = "daily_prices"
    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String, index=True)
    price = Column(Float)

Base.metadata.create_all(bind=engine)

app = FastAPI()

# 2. O Passaporte de Segurança (CORS) configurado logo após a criação da app
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Permite que o frontend receba os dados
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/api/price/{ticker}")
def get_price(ticker: str):
    acao = yf.Ticker(ticker)
    historico = acao.history(period="1d")
    
    if historico.empty:
        return {"erro": "Ação não encontrada"}
        
    preco_atual = float(historico['Close'].iloc[-1])
    
    db = SessionLocal()
    novo_preco = DailyPrice(ticker=ticker.upper(), price=preco_atual)
    db.add(novo_preco)
    db.commit()
    db.close()
    
    return {
        "ticker": ticker.upper(), 
        "preco": preco_atual, 
        "status": "Gravado com sucesso no Neon!"
    }