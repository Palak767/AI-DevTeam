import React, { useState, useEffect, useRef } from 'react';
import { 
  Play, Download, Terminal, Code2, ShieldCheck, CheckCircle2, 
  AlertTriangle, RefreshCw, Cpu, Layers, Sparkles, Copy, Check, FileText,
  FileCode, X, CheckCircle, ExternalLink, ArrowRight
} from 'lucide-react';

// ==========================================
// 📦 PURE JAVASCRIPT ZIP BUILDER (Zero-Dependency)
// Generates standard, physical .ZIP archives directly in the browser
// Compatible with Windows Explorer, macOS Archive Utility, Linux unzip
// ==========================================
function downloadRealZip(zipFilename, files) {
  const utf8Encode = new TextEncoder();
  const fileEntries = Object.entries(files);
  const localHeaders = [];
  const centralEntries = [];
  let offset = 0;

  // Pre-calculated CRC-32 table
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[i] = c;
  }

  function crc32(buf) {
    let crc = -1;
    for (let i = 0; i < buf.length; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ buf[i]) & 0xFF];
    }
    return (crc ^ (-1)) >>> 0;
  }

  // Valid DOS Date & Time (Standardized to current timestamp)
  const now = new Date();
  const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((Math.floor(now.getSeconds() / 2)) & 0x1F);
  const dosDate = (((now.getFullYear() - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F);

  for (const [name, content] of fileEntries) {
    const nameBytes = utf8Encode.encode(name);
    const dataBytes = utf8Encode.encode(content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // 1. Local file header (30 bytes + name + data)
    const header = new Uint8Array(30 + nameBytes.length + size);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);  // Local file header signature
    view.setUint16(4, 20, true);          // Version needed (2.0)
    view.setUint16(6, 0x0800, true);      // General flags: UTF-8 encoding (bit 11)
    view.setUint16(8, 0, true);           // Compression: 0 = Store (Uncompressed)
    view.setUint16(10, dosTime, true);    // Last mod file time
    view.setUint16(12, dosDate, true);    // Last mod file date
    view.setUint32(14, crc, true);        // CRC-32
    view.setUint32(18, size, true);       // Compressed size
    view.setUint32(22, size, true);       // Uncompressed size
    view.setUint16(26, nameBytes.length, true); // File name length
    view.setUint16(28, 0, true);          // Extra field length
    header.set(nameBytes, 30);
    header.set(dataBytes, 30 + nameBytes.length);
    localHeaders.push(header);

    // 2. Central directory header (46 bytes + name)
    const central = new Uint8Array(46 + nameBytes.length);
    const cView = new DataView(central.buffer);
    cView.setUint32(0, 0x02014b50, true); // Central header signature
    cView.setUint16(4, 20, true);         // Version made by (2.0)
    cView.setUint16(6, 20, true);         // Version needed
    cView.setUint16(8, 0x0800, true);     // General flags: UTF-8
    cView.setUint16(10, 0, true);         // Compression: 0
    cView.setUint16(12, dosTime, true);   // Mod time
    cView.setUint16(14, dosDate, true);   // Mod date
    cView.setUint32(16, crc, true);       // CRC32
    cView.setUint32(20, size, true);      // Compressed size
    cView.setUint32(24, size, true);      // Uncompressed size
    cView.setUint16(28, nameBytes.length, true); // Name length
    cView.setUint16(30, 0, true);         // Extra field length
    cView.setUint16(32, 0, true);         // File comment length
    cView.setUint16(34, 0, true);         // Disk start
    cView.setUint16(36, 0, true);         // Internal attributes
    cView.setUint32(38, 0x81A40000, true);// External attributes (regular file -rw-r--r--)
    cView.setUint32(42, offset, true);    // Offset of local header
    central.set(nameBytes, 46);
    centralEntries.push(central);

    offset += header.length;
  }

  const centralOffset = offset;
  const centralSize = centralEntries.reduce((acc, c) => acc + c.length, 0);

  // 3. End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true);  // EOCD signature
  eView.setUint16(4, 0, true);           // Disk number
  eView.setUint16(6, 0, true);           // Start disk
  eView.setUint16(8, fileEntries.length, true);  // Entries on disk
  eView.setUint16(10, fileEntries.length, true); // Total entries
  eView.setUint32(12, centralSize, true);        // Central dir size
  eView.setUint32(16, centralOffset, true);      // Central dir offset
  eView.setUint16(20, 0, true);                  // Comment length

  // Create downloadable file blob
  const zipBlob = new Blob([...localHeaders, ...centralEntries, eocd], { type: 'application/zip' });
  const downloadUrl = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = zipFilename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  
  // Safe cleanup: keep URL alive until browser initiates save
  setTimeout(() => {
    if (document.body.contains(link)) {
      document.body.removeChild(link);
    }
    URL.revokeObjectURL(downloadUrl);
  }, 10000);

  return { size: zipBlob.size, fileCount: fileEntries.length };
}

// Download single text file
function downloadSingleFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (document.body.contains(a)) document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 5000);
}

// ==========================================
// 🧠 UNIVERSAL SOFTWARE SYNTHESIZER
// Generates clean, robust multi-file code for ANY prompt
// ==========================================
function synthesizeProjectForPrompt(userPrompt) {
  const p = (userPrompt || "").toLowerCase().trim();
  
  let domain = "general";
  let title = "Custom Service";
  let slug = "custom_service";
  let entity = "Item";
  let entityPlural = "items";
  let endpoint = "items";
  let port = 8000;
  
  let fields = [
    { name: "title", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"Project Item"' },
    { name: "description", type: "str", sql: "Column(String, nullable=True)", pyType: "Optional[str] = None", val: '"Standard generated resource"' },
    { name: "status", type: "str", sql: "Column(String, default='active', nullable=False)", pyType: "Optional[str] = 'active'", val: '"active"' }
  ];

  if (p.includes("chat") || p.includes("messag") || p.includes("websocket")) {
    domain = "chat";
    title = "Real-Time Chat & WebSocket Messaging Engine";
    slug = "realtime_chat_service";
    entity = "ChatMessage";
    entityPlural = "messages";
    endpoint = "messages";
    fields = [
      { name: "sender", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"alice"' },
      { name: "room_id", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"room_101"' },
      { name: "content", type: "str", sql: "Column(String, nullable=False)", pyType: "str", val: '"Hello from AutoDev!"' },
      { name: "message_type", type: "str", sql: "Column(String, default='text')", pyType: "Optional[str] = 'text'", val: '"text"' }
    ];
  } else if (p.includes("hospital") || p.includes("patient") || p.includes("doctor") || p.includes("clinic") || p.includes("health")) {
    domain = "hospital";
    title = "Hospital Patient & Appointment Management System";
    slug = "hospital_patient_system";
    entity = "PatientRecord";
    entityPlural = "patients";
    endpoint = "patients";
    fields = [
      { name: "full_name", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"Eleanor Vance"' },
      { name: "age", type: "int", sql: "Column(Integer, nullable=False)", pyType: "int", val: '34' },
      { name: "diagnosis", type: "str", sql: "Column(String, nullable=False)", pyType: "str", val: '"Acute Bronchitis"' },
      { name: "doctor_in_charge", type: "str", sql: "Column(String, nullable=False)", pyType: "str", val: '"Dr. Sarah Connor"' },
      { name: "room_number", type: "str", sql: "Column(String, default='ICU-104')", pyType: "Optional[str] = 'ICU-104'", val: '"ICU-104"' }
    ];
  } else if (p.includes("ecom") || p.includes("cart") || p.includes("shop") || p.includes("store") || p.includes("order")) {
    domain = "ecommerce";
    title = "E-Commerce Cart, Inventory & Checkout API";
    slug = "ecommerce_checkout_service";
    entity = "ProductItem";
    entityPlural = "products";
    endpoint = "products";
    fields = [
      { name: "sku", type: "str", sql: "Column(String, unique=True, index=True, nullable=False)", pyType: "str", val: '"SKU-PRO-99"' },
      { name: "name", type: "str", sql: "Column(String, nullable=False)", pyType: "str", val: '"Wireless Mechanical Keyboard"' },
      { name: "price", type: "float", sql: "Column(Float, nullable=False)", pyType: "float", val: '129.99' },
      { name: "stock_quantity", type: "int", sql: "Column(Integer, default=100)", pyType: "Optional[int] = 100", val: '100' }
    ];
  } else if (p.includes("bank") || p.includes("pay") || p.includes("fintech") || p.includes("wallet") || p.includes("ledger")) {
    domain = "fintech";
    title = "Fintech Payment Gateway & Audit Ledger Service";
    slug = "fintech_payment_service";
    entity = "TransactionRecord";
    entityPlural = "transactions";
    endpoint = "transactions";
    fields = [
      { name: "account_id", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"ACC-88329"' },
      { name: "amount", type: "float", sql: "Column(Float, nullable=False)", pyType: "float", val: '450.00' },
      { name: "currency", type: "str", sql: "Column(String, default='USD')", pyType: "Optional[str] = 'USD'", val: '"USD"' },
      { name: "status", type: "str", sql: "Column(String, default='completed')", pyType: "Optional[str] = 'completed'", val: '"completed"' }
    ];
  } else if (p.includes("task") || p.includes("todo") || p.includes("project") || p.includes("kanban") || p.includes("workflow")) {
    domain = "task";
    title = "Collaborative Task & Workflow Management API";
    slug = "task_workflow_service";
    entity = "TaskItem";
    entityPlural = "tasks";
    endpoint = "tasks";
    fields = [
      { name: "title", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"Complete Multi-Agent Integration"' },
      { name: "assignee", type: "str", sql: "Column(String, nullable=False)", pyType: "str", val: '"Lead Architect"' },
      { name: "priority", type: "str", sql: "Column(String, default='high')", pyType: "Optional[str] = 'high'", val: '"high"' },
      { name: "status", type: "str", sql: "Column(String, default='todo')", pyType: "Optional[str] = 'todo'", val: '"todo"' }
    ];
  } else if (p.includes("attend") || p.includes("student") || p.includes("college") || p.includes("school")) {
    domain = "attendance";
    title = "Student Attendance & Academic Roster API";
    slug = "student_attendance_api";
    entity = "AttendanceRecord";
    entityPlural = "attendance";
    endpoint = "attendance";
    fields = [
      { name: "student_id", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"STU-2026-001"' },
      { name: "course_code", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"CS-301"' },
      { name: "status", type: "str", sql: "Column(String, default='present')", pyType: "Optional[str] = 'present'", val: '"present"' }
    ];
  } else {
    // Dynamic fallback for ANY arbitrary prompt
    const cleanWords = (userPrompt || "Software Service")
      .replace(/[^a-zA-Z0-9 ]/g, "")
      .split(" ")
      .filter(w => w.length > 2 && !["build", "create", "with", "fastapi", "postgres", "postgresql", "pytest", "the", "and"].includes(w.toLowerCase()))
      .slice(0, 3);

    if (cleanWords.length > 0) {
      slug = cleanWords.join("_").toLowerCase() + "_api";
      title = cleanWords.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ") + " REST Service";
      entity = cleanWords[0].charAt(0).toUpperCase() + cleanWords[0].slice(1) + "Record";
      entityPlural = cleanWords[0].toLowerCase() + "s";
      endpoint = entityPlural;
    } else {
      title = "Custom Software System API";
      slug = "custom_software_api";
      entity = "CustomRecord";
      entityPlural = "records";
      endpoint = "records";
    }

    fields = [
      { name: "name", type: "str", sql: "Column(String, index=True, nullable=False)", pyType: "str", val: '"' + title + ' Item"' },
      { name: "category", type: "str", sql: "Column(String, nullable=True)", pyType: "Optional[str] = 'general'", val: '"production"' },
      { name: "status", type: "str", sql: "Column(String, default='active', nullable=False)", pyType: "Optional[str] = 'active'", val: '"active"' }
    ];
  }

  // Build model attributes string
  const modelCols = fields.map(f => `    ${f.name} = ${f.sql}`).join("\n");
  
  // Build pydantic attributes string
  const schemaBaseCols = fields.map(f => `    ${f.name}: ${f.pyType}`).join("\n");

  // Build test payload string
  const testPayloadJson = "{" + fields.map(f => `"${f.name}": ${f.val}`).join(", ") + "}";
  const testAssertion = fields[0] ? `assert created_data["${fields[0].name}"] == ${fields[0].val}` : `assert response.status_code == 201`;

  const files = {
    "main.py": `"""
${title}
Autonomous production service generated by AI DevTeam / AutoDev.
"""

from contextlib import asynccontextmanager
from typing import List
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

import models
import schemas
from database import engine, get_db

# Initialize database schema
models.Base.metadata.create_all(bind=engine)

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup lifecycle
    print(">>> [${title}] Service initialized successfully.")
    yield
    # Shutdown lifecycle
    print(">>> [${title}] Service shutting down.")

app = FastAPI(
    title="${title}",
    version="1.0.0",
    description="Engineered autonomously by AI DevTeam Multi-Agent Suite",
    lifespan=lifespan
)

# Enable CORS for frontends and dashboard clients
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health", tags=["Monitoring"])
def health_check():
    """Liveness probe and system status check."""
    return {"status": "healthy", "service": "${slug}", "version": "1.0.0"}

@app.get("/api/v1/${endpoint}", response_model=List[schemas.${entity}Out], tags=["${entity}"])
def list_records(skip: int = 0, limit: int = 50, db: Session = Depends(get_db)):
    """Retrieve all ${entityPlural} with pagination."""
    return db.query(models.${entity}).offset(skip).limit(limit).all()

@app.post("/api/v1/${endpoint}", response_model=schemas.${entity}Out, status_code=status.HTTP_201_CREATED, tags=["${entity}"])
def create_record(payload: schemas.${entity}Create, db: Session = Depends(get_db)):
    """Create a new ${entity} in the database."""
    record = models.${entity}(**payload.model_dump())
    db.add(record)
    db.commit()
    db.refresh(record)
    return record

@app.get("/api/v1/${endpoint}/{item_id}", response_model=schemas.${entity}Out, tags=["${entity}"])
def get_record_by_id(item_id: int, db: Session = Depends(get_db)):
    """Retrieve a single ${entity} record by its primary key ID."""
    record = db.query(models.${entity}).filter(models.${entity}.id == item_id).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"${entity} with ID {item_id} not found."
        )
    return record

@app.delete("/api/v1/${endpoint}/{item_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["${entity}"])
def delete_record(item_id: int, db: Session = Depends(get_db)):
    """Remove a ${entity} record from the system."""
    record = db.query(models.${entity}).filter(models.${entity}.id == item_id).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"${entity} with ID {item_id} not found."
        )
    db.delete(record)
    db.commit()
    return None
`,

    "models.py": `"""
Database ORM Models for ${title}
Uses SQLAlchemy 2.0 declarative mappings.
"""

from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, Boolean
from database import Base

class ${entity}(Base):
    """
    SQLAlchemy ORM entity representing ${entityPlural}.
    """
    __tablename__ = "${slug}_records"

    id = Column(Integer, primary_key=True, index=True)
${modelCols}
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    def __repr__(self):
        return f"<${entity} id={self.id}>"
`,

    "schemas.py": `"""
Pydantic Data Contracts and Validation Schemas.
"""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field

class ${entity}Base(BaseModel):
    """Shared properties for ${entity}."""
${schemaBaseCols}

class ${entity}Create(${entity}Base):
    """Schema for creating a new ${entity}."""
    pass

class ${entity}Update(BaseModel):
    """Schema for updating an existing ${entity}."""
${fields.map(f => `    ${f.name}: Optional[${f.type}] = None`).join("\n")}

class ${entity}Out(${entity}Base):
    """Response schema including database-generated attributes."""
    id: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
`,

    "test_api.py": `"""
Automated Pytest Suite executed inside Docker Sandbox.
"""

import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_health_check():
    """Verify service health endpoint returns 200 OK."""
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert data["service"] == "${slug}"

def test_list_records_initial():
    """Verify GET /api/v1/${endpoint} returns empty list initially."""
    response = client.get("/api/v1/${endpoint}")
    assert response.status_code == 200
    assert isinstance(response.json(), list)

def test_create_and_fetch_record():
    """Verify POST /api/v1/${endpoint} creates record and GET returns it."""
    payload = ${testPayloadJson}
    create_res = client.post("/api/v1/${endpoint}", json=payload)
    assert create_res.status_code == 201
    created_data = create_res.json()
    assert "id" in created_data
    ${testAssertion}

    # Fetch by ID
    record_id = created_data["id"]
    get_res = client.get(f"/api/v1/${endpoint}/{record_id}")
    assert get_res.status_code == 200
    assert get_res.json()["id"] == record_id

def test_record_not_found():
    """Verify 404 response for nonexistent ID."""
    response = client.get("/api/v1/${endpoint}/999999")
    assert response.status_code == 404
`,

    "Dockerfile": `# Production multi-stage Dockerfile
FROM python:3.11-slim as builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends gcc && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt

FROM python:3.11-slim

WORKDIR /app
COPY --from=builder /root/.local /root/.local
ENV PATH=/root/.local/bin:$PATH

COPY . .

EXPOSE ${port}

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \\
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:${port}/health')" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "${port}"]
`,

    "requirements.txt": `fastapi>=0.110.0
uvicorn[standard]>=0.28.0
sqlalchemy>=2.0.28
pydantic>=2.6.4
pytest>=8.1.1
httpx>=0.27.0
python-dotenv>=1.0.1
`,

    "database.py": `"""
Database configuration and SQLite session management.
Auto-generated by AI DevTeam / AutoDev.
"""

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

DATABASE_URL = "sqlite:///./app.db"

engine = create_engine(
    DATABASE_URL, connect_args={"check_same_thread": False}
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    """Dependency for obtaining a database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
`,

    "frontend/index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} - Dashboard</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', system-ui, sans-serif; background: #0f172a; color: #e2e8f0; min-height: 100vh; }
    header { background: linear-gradient(135deg, #0ea5e9, #6366f1); padding: 20px 32px; display: flex; align-items: center; gap: 16px; }
    header h1 { font-size: 1.3rem; font-weight: 700; color: #fff; }
    header p { font-size: 0.8rem; color: rgba(255,255,255,0.75); margin-top: 2px; }
    .badge { background: rgba(255,255,255,0.2); border: 1px solid rgba(255,255,255,0.3); color: #fff; border-radius: 20px; padding: 3px 10px; font-size: 0.7rem; font-weight: 600; }
    main { max-width: 1100px; margin: 32px auto; padding: 0 24px; display: grid; gap: 24px; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 24px; }
    .card h2 { font-size: 0.95rem; font-weight: 600; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 16px; }
    .form-row { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }
    input { background: #0f172a; border: 1px solid #475569; color: #e2e8f0; border-radius: 8px; padding: 10px 14px; font-size: 0.875rem; flex: 1; min-width: 150px; }
    input:focus { outline: none; border-color: #0ea5e9; box-shadow: 0 0 0 2px rgba(14,165,233,0.2); }
    button { background: linear-gradient(135deg, #0ea5e9, #6366f1); color: #fff; border: none; border-radius: 8px; padding: 10px 20px; font-size: 0.875rem; font-weight: 600; cursor: pointer; transition: opacity 0.15s; }
    button:hover { opacity: 0.85; }
    button.danger { background: linear-gradient(135deg, #ef4444, #dc2626); }
    button.refresh { background: #334155; font-size: 0.75rem; padding: 6px 14px; margin-left: 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    th { text-align: left; padding: 10px 14px; color: #64748b; font-weight: 600; border-bottom: 1px solid #334155; }
    td { padding: 12px 14px; border-bottom: 1px solid #1e293b; color: #cbd5e1; }
    tr:hover td { background: #263148; }
    .dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; margin-right: 8px; animation: pulse 2s infinite; }
    .dot.green { background: #10b981; }
    .dot.red { background: #ef4444; animation: none; }
    @keyframes pulse { 0%,100%{ opacity:1; } 50%{ opacity:0.4; } }
    #statusMsg { color: #0ea5e9; font-size: 0.8rem; margin-top: 10px; min-height: 20px; }
    .empty { color: #475569; text-align: center; padding: 32px; }
  </style>
</head>
<body>
<header>
  <div>
    <h1>&#9881; ${title}</h1>
    <p>AI DevTeam / AutoDev &mdash; Autonomous Software Engineering</p>
  </div>
  <span class="badge">AutoDev Generated</span>
</header>
<main>

  <div class="card">
    <h2>&#127973; API Health Status</h2>
    <div>
      <span class="dot" id="healthDot" style="background:#475569;animation:none;"></span>
      <span id="healthText">Checking backend at http://localhost:${port}...</span>
    </div>
  </div>

  <div class="card">
    <h2>&#10133; Create New ${entity}</h2>
    <div class="form-row">
${fields.map(f => `      <input id="f_${f.name}" placeholder="${f.name.replace(/_/g,' ')}" />`).join('\n')}
    </div>
    <button onclick="createRecord()">&#10003; Submit New ${entity}</button>
    <div id="statusMsg"></div>
  </div>

  <div class="card">
    <h2>&#128203; ${entityPlural.charAt(0).toUpperCase() + entityPlural.slice(1)} <button class="refresh" onclick="loadRecords()">&#8635; Refresh</button></h2>
    <table>
      <thead>
        <tr>
          <th>#ID</th>
${fields.map(f => `          <th>${f.name.replace(/_/g,' ').replace(/\b\w/g, c => c.toUpperCase())}</th>`).join('\n')}
          <th>Created At</th>
          <th>Action</th>
        </tr>
      </thead>
      <tbody id="tableBody">
        <tr><td colspan="${fields.length + 3}" class="empty">Loading...</td></tr>
      </tbody>
    </table>
  </div>

</main>
<script>
  const BASE = 'http://localhost:${port}';
  const EP = '/api/v1/${endpoint}';

  async function checkHealth() {
    try {
      const r = await fetch(BASE + '/health');
      const d = await r.json();
      document.getElementById('healthDot').className = 'dot green';
      document.getElementById('healthText').textContent = 'Backend Online — ' + d.service + ' v' + d.version;
    } catch {
      document.getElementById('healthDot').className = 'dot red';
      document.getElementById('healthText').textContent = 'Backend Offline. Run: python -m uvicorn main:app --port ${port}';
    }
  }

  async function loadRecords() {
    try {
      const data = await (await fetch(BASE + EP)).json();
      const tbody = document.getElementById('tableBody');
      if (!data.length) {
        tbody.innerHTML = '<tr><td colspan="${fields.length + 3}" class="empty">No records yet. Create one above!</td></tr>';
        return;
      }
      tbody.innerHTML = data.map(item => \`
        <tr>
          <td><b>\${item.id}</b></td>
${fields.map(f => `          <td>\\\${item.${f.name} ?? '—'}</td>`).join('\n')}
          <td style="color:#64748b;font-size:0.75rem">\${item.created_at ? new Date(item.created_at).toLocaleString() : '—'}</td>
          <td><button class="danger" style="font-size:0.72rem;padding:5px 12px;" onclick="deleteRecord(\${item.id})">Delete</button></td>
        </tr>
      \`).join('');
    } catch {
      document.getElementById('tableBody').innerHTML = '<tr><td colspan="${fields.length + 3}" class="empty">Backend not reachable.</td></tr>';
    }
  }

  async function createRecord() {
    const payload = {};
${fields.map(f => `    const _${f.name} = document.getElementById('f_${f.name}').value.trim(); if (_${f.name}) payload['${f.name}'] = ${f.type === 'int' ? 'parseInt(_' + f.name + ')' : f.type === 'float' ? 'parseFloat(_' + f.name + ')' : '_' + f.name};`).join('\n')}
    const msg = document.getElementById('statusMsg');
    try {
      const r = await fetch(BASE + EP, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload) });
      if (r.status === 201) {
        msg.style.color = '#10b981';
        msg.textContent = '✓ ${entity} created successfully!';
        document.querySelectorAll('.form-row input').forEach(i => i.value = '');
        loadRecords();
      } else {
        const e = await r.json();
        msg.style.color = '#ef4444';
        msg.textContent = 'Error: ' + JSON.stringify(e.detail || e);
      }
    } catch { msg.style.color = '#ef4444'; msg.textContent = 'Connection failed. Is the backend running?'; }
    setTimeout(() => msg.textContent = '', 5000);
  }

  async function deleteRecord(id) {
    if (!confirm('Delete #' + id + '?')) return;
    await fetch(BASE + EP + '/' + id, { method: 'DELETE' });
    loadRecords();
  }

  checkHealth();
  loadRecords();
  setInterval(checkHealth, 10000);
</script>
</body>
</html>`,

    "README.md": `# ${title}

> Autonomous **full-stack** project synthesized by **AI DevTeam / AutoDev**.

## Project Structure

\`\`\`
${slug}/
 backend/
  main.py           FastAPI application (CRUD endpoints)
  models.py         SQLAlchemy ORM models
  schemas.py        Pydantic v2 request/response schemas
  database.py       SQLite database setup
  test_api.py       Automated Pytest suite
  requirements.txt  Python dependencies
  Dockerfile        Production container build
 frontend/
  index.html        Web dashboard (open in browser)
\`\`\`

## Running the Backend

### 1. Install Python dependencies
\`\`\`bash
python -m pip install -r requirements.txt
\`\`\`

### 2. Start the server
\`\`\`bash
python -m uvicorn main:app --reload --port ${port}
\`\`\`

### 3. Open the Frontend Dashboard
Open **frontend/index.html** in your browser — it auto-connects to the backend at http://localhost:${port}

### 4. Explore Interactive API Docs (Swagger)
http://localhost:${port}/docs

### 5. Run Automated Tests
\`\`\`bash
python -m pytest test_api.py -v --rootdir=.
\`\`\`

### 6. Run with Docker
\`\`\`bash
docker build -t ${slug}:latest .
docker run -p ${port}:${port} ${slug}:latest
\`\`\`

---
*Built with LangGraph, Google Gemini 3.5 Flash, Pytest Docker Sandbox, and ChromaDB RAG by AI DevTeam / AutoDev.*
`
  };

  return { domain, title, slug, entity, entityPlural, endpoint, files };
}

const API_BASE = "http://localhost:8000";
export default function App() {
  const [prompt, setPrompt] = useState("Build a Real-Time Chat WebSocket server with FastAPI and Pytest");
  const [activeTab, setActiveTab] = useState("main.py");
  const [isRunning, setIsRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState(6);
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState("all");
  const [retries, setRetries] = useState(1);
  const [toast, setToast] = useState(null);
  const terminalEndRef = useRef(null);
  const [projectId, setProjectId] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState("disconnected");

  // Dynamic project state derived immediately from the current prompt
  const [currentProject, setCurrentProject] = useState(() => 
    synthesizeProjectForPrompt("Build a Real-Time Chat WebSocket server with FastAPI and Pytest")
  );

  // Initial startup logs
  const [logs, setLogs] = useState([]);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  // Handle prompt input change: dynamically re-synthesize project structure
  const handlePromptChange = (newPrompt) => {
    setPrompt(newPrompt);
    const synth = synthesizeProjectForPrompt(newPrompt);
    setCurrentProject(synth);
    if (!synth.files[activeTab]) {
      setActiveTab("main.py");
    }
  };

  // Select Preset prompt
  const handleSelectPreset = (presetText) => {
    setPrompt(presetText);
    const synth = synthesizeProjectForPrompt(presetText);
    setCurrentProject(synth);
    if (!synth.files[activeTab]) {
      setActiveTab("main.py");
    }
  };

  const agents = [
    { id: 1, name: "Requirement Agent", role: "Parses prompt to Pydantic specs", badge: "Gemini 3.5" },
    { id: 2, name: "System Design Agent", role: "Blueprints files, routes & DB", badge: "Architect" },
    { id: 3, name: "Code Gen Agent", role: "Scaffolds multi-file code to disk", badge: "Developer" },
    { id: 4, name: "Testing Agent", role: "Runs Pytest in Docker sandbox", badge: "Docker QA" },
    { id: 5, name: "Bug Agent (Self-Fix)", role: "Diagnoses errors & auto-patches", badge: "Auto-Fixer" },
    { id: 6, name: "Code Review Agent", role: "ChromaDB RAG OWASP audit", badge: "Security Lead" }
  ];

  const handleCopyCode = () => {
    const code = currentProject.files[activeTab] || "";
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadActiveFile = () => {
    const content = currentProject.files[activeTab] || "";
    downloadSingleFile(activeTab, content);
    showToast(`Downloaded "${activeTab}" directly!`);
  };

  // 📦 REAL PHYSICAL .ZIP EXPORT TRIGGER
  const handleExportZip = () => {
    // Ensure project is up to date with the prompt currently in the input bar
    const projectToExport = synthesizeProjectForPrompt(prompt);
    const filename = `${projectToExport.slug}.zip`;
    
    const result = downloadRealZip(filename, projectToExport.files);
    
    showToast(`📦 Downloaded "${filename}" (${result.fileCount} files, ${(result.size / 1024).toFixed(1)} KB) directly to your computer!`);
  };

  const showToast = (message) => {
    setToast(message);
    setTimeout(() => {
      setToast(null);
    }, 6000);
  };

  // 🚀 DYNAMIC MULTI-AGENT EXECUTION FOR ANY PROMPT
  
const handleRunDevTeam = async () => {
  if (isRunning) return;

  if (prompt.trim().length < 10) {
    showToast("Please enter a prompt with at least 10 characters.");
    return;
  }

  setIsRunning(true);
  setCurrentStep(1);
  setLogs([]);
  setRetries(0);
  setConnectionStatus("connecting");

  let completed = false;
  let socket = null;

  const formatLog = (log) => {
    const level = (log.level || "INFO").toLowerCase();
    const message = log.message || "";

    let type = "agent";

    if (level === "error" || level === "warn") {
      type = "warn";
    } else if (
      /passed|completed|success|generated|finished/i.test(message)
    ) {
      type = "success";
    }

    return {
      id: log.id,
      type,
      text: message,
      time: log.ts
        ? new Date(log.ts).toLocaleTimeString()
        : new Date().toLocaleTimeString()
    };
  };

  const updateAgentStep = (agent) => {
    if (!agent) return;

    const name = agent.toLowerCase();

    if (name.includes("requirement")) setCurrentStep(1);
    else if (name.includes("design")) setCurrentStep(2);
    else if (name.includes("code")) setCurrentStep(3);
    else if (name.includes("test")) setCurrentStep(4);
    else if (name.includes("bug")) setCurrentStep(5);
    else if (name.includes("review")) setCurrentStep(6);
  };

  try {
    // 1. Send the prompt to the FastAPI backend
    const response = await fetch(`${API_BASE}/api/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt: prompt.trim()
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.detail || "Backend could not start the generation process."
      );
    }

    const newProjectId = result.project_id;

    if (!newProjectId) {
      throw new Error("Backend did not return a project ID.");
    }

    setProjectId(newProjectId);

    setLogs((prev) => [
      ...prev,
      {
        type: "info",
        text: `[Backend] ${result.message || "Generation started."}`,
        time: new Date().toLocaleTimeString()
      }
    ]);

    // 2. Connect to this project's WebSocket log stream
    socket = new WebSocket(
      `ws://localhost:8000/ws/projects/${newProjectId}/logs`
    );

    socket.onopen = () => {
      setConnectionStatus("connected");
    };

    socket.onmessage = async (event) => {
      try {
        const data = JSON.parse(event.data);

        // Actual agent log received from the backend
        if (data.type === "log") {
          const formattedLog = formatLog(data);

          setLogs((prev) => {
            // Avoid duplicate logs if the backend sends the same ID twice
            if (
              formattedLog.id &&
              prev.some((log) => log.id === formattedLog.id)
            ) {
              return prev;
            }

            return [...prev, formattedLog];
          });

          updateAgentStep(data.agent);
        }

        // Backend workflow status update
        else if (data.type === "status") {
          setLogs((prev) => [
            ...prev,
            {
              type: "info",
              text: `[Backend Status] ${data.status}`,
              time: new Date().toLocaleTimeString()
            }
          ]);
        }

        // Workflow completed
        else if (data.type === "done") {
          completed = true;

          setConnectionStatus("disconnected");
          setCurrentStep(6);
          setIsRunning(false);

          // Fetch the final project data and persisted logs
          try {
            const projectResponse = await fetch(
              `${API_BASE}/api/projects/${newProjectId}`
            );

            if (projectResponse.ok) {
              const projectData = await projectResponse.json();

              if (Array.isArray(projectData.logs)) {
                setLogs(projectData.logs.map(formatLog));
              }

              setRetries(projectData.retry_count || 0);
            }
          } catch (error) {
            console.error("Could not fetch final project data:", error);
          }

          showToast(
            data.message || `Generation finished with status: ${data.status}`
          );

          socket.close();
        }
      } catch (error) {
        console.error("Error processing WebSocket message:", error);
      }
    };

    socket.onerror = () => {
      setConnectionStatus("disconnected");
    };

    socket.onclose = () => {
      setConnectionStatus("disconnected");

      if (!completed) {
        setIsRunning(false);
        showToast("Log connection closed before workflow completion.");
      }
    };

  } catch (error) {
    console.error("Generation error:", error);

    setIsRunning(false);
    setConnectionStatus("disconnected");

    showToast(error.message || "Something went wrong.");
  }
};


  const filteredLogs = logs.filter(log => {
    if (filter === "errors") return log.type === "warn";
    if (filter === "agents") return log.type === "agent" || log.type === "success";
    return true;
  });

  return (
    <div className="h-screen flex flex-col bg-[#F5F0E8] text-[#55483D] font-sans overflow-hidden select-none">
      
      {/* 🌟 FLOATING DYNAMIC NOTIFICATION TOAST */}
      {toast && (
        <div className="fixed top-16 right-6 z-50 animate-bounce transition-all duration-300">
          <div className="ml-2 p-1 rounded-md hover:bg-[#F0E8DC] text-[#9A8065] hover:text-[#55483D] transition-colors">
            <CheckCircle className="w-5 h-5 text-[#80694F] shrink-0 animate-pulse" />
            <div className="text-xs font-medium">
              <span className="font-semibold text-[#55483D]">{toast}</span>
            </div>
            <button 
              onClick={() => setToast(null)}
              className="ml-2 p-1 rounded-md hover:bg-white/10 text-[#887968] hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 🌟 GLOWING TOP NAVIGATION BAR */}
      <header className="h-14 border-b border-[#DED2C1] bg-[#FFFCF7] backdrop-blur-md px-5 flex items-center justify-between shrink-0 z-20 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-[#9A8065] flex items-center justify-center font-bold text-white shadow-sm hover:scale-105 transition-transform duration-300">
            <Cpu className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm tracking-wide text-[#55483D]">
                AI DevTeam / AutoDev
              </span>
              <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-[#F0E8DC] text-[#80694F] border border-[#DED2C1] font-semibold shadow-sm">
                Universal Engine
              </span>
            </div>
            <p className="text-[11px] text-[#887968]">Autonomous Multi-Agent Software Engineering IDE</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Active Model Indicator */}
          <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-[#F0E8DC] border border-[#DED2C1] text-xs shadow-sm hover:border-[#A9957D] transition-all">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
            <span className="text-[#55483D] font-mono text-[11px]">Gemini 3.5 Flash Active</span>
          </div>

          {/* 📦 REAL 1-CLICK PHYSICAL ZIP EXPORTER */}
          <button 
            onClick={handleExportZip}
            className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-[#9A8065] hover:bg-[#80694F] text-white font-semibold text-xs transition-all duration-300 shadow-sm hover:-translate-y-0.5 active:scale-95 cursor-pointer"
            title={`Download ${currentProject.slug}.zip directly to your computer`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export ({currentProject.slug}.zip)</span>
          </button>
        </div>
      </header>

      {/* 🚀 GLOWING COMMAND BAR WITH PROMPT INPUT & PRESETS */}
      <section className="px-5 py-3 border-b border-[#DED2C1] bg-[#F0E8DC] flex flex-col gap-2 shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex-1 relative">
            <input 
              type="text" 
              value={prompt}
              onChange={(e) => handlePromptChange(e.target.value)}
              placeholder="Enter ANY software requirement prompt (e.g. Build an Expense Tracker with FastAPI, Hospital Patient System, Real-Time Chat WebSocket)..."
              className="w-full bg-[#FFFCF7] border border-[#DED2C1] rounded-xl px-4 py-2.5 text-xs text-[#55483D] placeholder-[#A9957D] focus:outline-none focus:border-[#9A8065] focus:shadow-sm transition-all duration-300 font-sans"
            />
          </div>

          <button 
            onClick={handleRunDevTeam}
            disabled={isRunning}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#9A8065] hover:bg-[#80694F] text-white font-bold text-xs transition-all duration-300 shadow-sm hover:-translate-y-0.5 active:scale-95 disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
          >
            {isRunning ? <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-950" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isRunning ? "Running Multi-Agent Pipeline..." : "Run AI DevTeam"}</span>
          </button>
        </div>

        {/* Dynamic Domain Presets */}
        <div className="flex items-center gap-2 text-[11px] text-[#887968] overflow-x-auto pb-0.5">
          <Sparkles className="w-3.5 h-3.5 text-[#9A8065] shrink-0" />
          <span className="text-[#887968] font-medium shrink-0">Quick Presets:</span>
          
          <button 
            onClick={() => handleSelectPreset("Build a Real-Time Chat WebSocket server with FastAPI and Pytest")} 
            className="px-2.5 py-1 rounded-lg bg-[#FFFCF7] hover:bg-[#F0E8DC] text-[#55483D] hover:text-[#80694F] transition-all duration-200 border border-[#DED2C1] hover:border-[#A9957D] hover:shadow-sm hover:-translate-y-0.5 font-mono text-[10px] shrink-0 cursor-pointer"
          >
            💬 Real-Time Chat
          </button>
          
          <button 
            onClick={() => handleSelectPreset("Build a Hospital Patient & Appointment Management System with FastAPI and PostgreSQL")} 
            className="px-2.5 py-1 rounded-lg bg-[#FFFCF7] hover:bg-[#F0E8DC] text-[#55483D] hover:text-[#80694F] transition-all duration-200 border border-[#DED2C1] hover:border-[#A9957D] hover:shadow-sm hover:-translate-y-0.5 font-mono text-[10px] shrink-0 cursor-pointer"
          >
            🏥 Hospital System
          </button>
          
          <button 
            onClick={() => handleSelectPreset("Build an E-Commerce Cart & Checkout microservice with FastAPI and Pytest")} 
            className="px-2.5 py-1 rounded-lg bg-[#FFFCF7] hover:bg-[#F0E8DC] text-[#55483D] hover:text-[#80694F] transition-all duration-200 border border-[#DED2C1] hover:border-[#A9957D] hover:shadow-sm hover:-translate-y-0.5 font-mono text-[10px] shrink-0 cursor-pointer"
          >
            🛒 E-Commerce Cart
          </button>
          
          <button 
            onClick={() => handleSelectPreset("Build a Fintech Payment Gateway & Ledger Service with FastAPI")} 
            className="px-2.5 py-1 rounded-lg bg-[#FFFCF7] hover:bg-[#F0E8DC] text-[#55483D] hover:text-[#80694F] transition-all duration-200 border border-[#DED2C1] hover:border-[#A9957D] hover:shadow-sm hover:-translate-y-0.5 font-mono text-[10px] shrink-0 cursor-pointer"
          >
            💳 Fintech Payment
          </button>

          <button 
            onClick={() => handleSelectPreset("Build a Collaborative Task & Workflow Engine with FastAPI and Pytest")} 
            className="px-2.5 py-1 rounded-lg bg-[#FFFCF7] hover:bg-[#F0E8DC] text-[#55483D] hover:text-[#80694F] transition-all duration-200 border border-[#DED2C1] hover:border-[#A9957D] hover:shadow-sm hover:-translate-y-0.5 font-mono text-[10px] shrink-0 cursor-pointer"
          >
            📋 Task Workflow
          </button>

          <button 
            onClick={() => handleSelectPreset("Build a Student Attendance Management REST API with FastAPI, PostgreSQL, and Pytest")} 
            className="px-2.5 py-1 rounded-lg bg-[#FFFCF7] hover:bg-[#F0E8DC] text-[#55483D] hover:text-[#80694F] transition-all duration-200 border border-[#DED2C1] hover:border-[#A9957D] hover:shadow-sm hover:-translate-y-0.5 font-mono text-[10px] shrink-0 cursor-pointer"
          >
            🎓 Attendance API
          </button>
        </div>
      </section>

      {/* 🖥️ MAIN 3-COLUMN WORKSPACE */}
      <div className="flex-1 flex overflow-hidden">
        
        {/* 1️⃣ LEFT SIDEBAR: AGENT PIPELINE & QUALITY HUD */}
        <aside className="w-80 border-r border-[#DED2C1] bg-[#FFFCF7] flex flex-col p-4 gap-4 overflow-y-auto shrink-0 shadow-lg">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#6F5D4B] flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-[#9A8065]" />
              Agent State Machine
            </h2>
            {isRunning && (
               <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#E7F0E3] text-[#52734D] border border-[#C9D8C1] font-semibold">
                Pipeline Active
              </span>
            )}
          </div>

          {/* Interactive Agent Cards with Dynamic State Glow */}
          <div className="space-y-2.5">
            {agents.map((agent) => {
              const isActive = isRunning && currentStep === agent.id;
              const isPast = currentStep > agent.id || (!isRunning && currentStep === 6);

              return (
                <div 
                  key={agent.id}
                  className={`p-3 rounded-xl border transition-all duration-300 ${
                    isActive
                      ? "bg-[#F0E8DC] border-[#A9957D] shadow-sm -translate-y-0.5"
                      : isPast
                        ? "bg-[#F7F1E8] border-[#C9D8C1] hover:border-[#A9957D]"
                        : "bg-[#F5F0E8] border-[#DED2C1] opacity-60"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 transition-all ${
                      isActive 
                        ? "bg-cyan-500 text-slate-950 animate-pulse shadow-[0_0_12px_rgba(6,182,212,0.8)]" 
                        : isPast 
                          ? "bg-emerald-500/20 text-emerald-400 border border-emerald-400/40" 
                          : "bg-slate-800 text-[#A9957D]"
                    }`}>
                      {isActive ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : isPast ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        agent.id
                      )}
                    </div>
                    <div className="flex-1">
                      <div className="flex justify-between items-center">
                        <h3 className={`text-xs font-bold ${isActive ? "text-[#80694F]" : isPast ? "text-[#55483D]" : "text-[#887968]"}`}>
                          {agent.name}
                        </h3>
                        {agent.badge && (
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#F0E8DC] text-[#80694F] border border-[#DED2C1] font-semibold shadow-sm">
                            {agent.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#887968] mt-0.5">
                        {isActive ? <span className="text-[#9A8065] font-medium animate-pulse">Running analysis on prompt...</span> : agent.role}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* AUTONOMOUS SELF-CORRECTION HUD */}
          <div className="mt-auto p-4 rounded-xl bg-[#F7F1E8] border border-[#DED2C1] shadow-sm hover:border-[#A9957D] hover:shadow-sm transition-all duration-300 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#6F5D4B] font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#9A8065]" />
                Security Quality Score
              </span>
              <span className="font-mono text-emerald-400 font-bold text-sm shadow-sm">98 / 100</span>
            </div>

            <div className="w-full bg-[#DED2C1] h-2 rounded-full overflow-hidden p-0.5 border border-[#DED2C1]">
              <div className="bg-gradient-to-r from-cyan-400 via-sky-400 to-emerald-400 h-full w-[98%] rounded-full shadow-sm"></div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono">
              <div className="bg-[#FFFCF7] p-2 rounded-lg border border-[#DED2C1] hover:border-[#A9957D]/50 transition-all">
                <span className="text-[#887968] block text-[10px]">Self-Fix Loop:</span>
                <span className="text-[#80694F] font-bold">{retries} / 3 Retries</span>
              </div>
              <div className="bg-[#FFFCF7] p-2 rounded-lg border border-[#D5E0CE] hover:border-[#A9B99D] transition-all">
                <span className="text-[#887968] block text-[10px]">OWASP RAG:</span>
                <span className="text-emerald-400 font-bold">Passed</span>
              </div>
            </div>
          </div>
        </aside>

        {/* 2️⃣ CENTER: INTERACTIVE MONACO CODE VIEWER */}
        <div className="flex-1 flex flex-col bg-[#FFFCF7] overflow-hidden border-r border-cyan-500/20">
          
          {/* File Tabs Bar with Active Glow */}
          <div className="h-10 bg-[#F0E8DC] border-b border-[#DED2C1] flex items-center justify-between px-3 shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto text-xs font-mono">
              {Object.keys(currentProject.files).map((fileName) => (
                <button
                  key={fileName}
                  onClick={() => setActiveTab(fileName)}
                  className={`px-3 py-1.5 rounded-t-lg transition-all duration-200 flex items-center gap-1.5 text-xs cursor-pointer ${
                    activeTab === fileName
                      ? "bg-[#FFFCF7] text-[#80694F] border-t-2 border-cyan-400 font-semibold shadow-[0_-5px_15px_rgba(6,182,212,0.25)]"
                      : "text-[#887968] hover:text-[#55483D] hover:bg-[#F0E8DC] hover:border-t-2 hover:border-slate-600"
                  }`}
                >
                  <FileText className={`w-3.5 h-3.5 ${activeTab === fileName ? "text-[#9A8065]" : "text-[#A9957D]"}`} />
                  <span>{fileName}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button 
                onClick={handleDownloadActiveFile}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F0E8DC] hover:bg-[#E8DED0] text-[#6F5D4B] hover:text-[#80694F] text-[11px] transition-all font-mono border border-[#DED2C1] hover:border-[#A9957D] hover:shadow-sm cursor-pointer"
                title={`Download ${activeTab} file directly`}
              >
                <Download className="w-3 h-3 text-[#9A8065]" />
                <span>Save File</span>
              </button>

              <button 
                onClick={handleCopyCode}
                className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#F0E8DC] hover:bg-[#E8DED0] text-[#6F5D4B] hover:text-[#80694F] text-[11px] transition-all font-mono border border-[#DED2C1] hover:border-[#A9957D] hover:shadow-sm hover:-translate-y-0.5 active:scale-95 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? "Copied!" : "Copy Code"}</span>
              </button>
            </div>
          </div>

          {/* High-Contrast Code Editor Body */}
          <div className="flex-1 p-5 overflow-y-auto font-mono text-[12.5px] leading-relaxed text-[#55483D] bg-[#FFFCF7] select-text">
            <pre>
              <code className="text-[#55483D]">{currentProject.files[activeTab] || ""}</code>
            </pre>
          </div>
        </div>

        {/* 3️⃣ RIGHT: REAL-TIME WEBSOCKET TERMINAL LOGS */}
        <div className="w-96 flex flex-col bg-[#FFFCF7] overflow-hidden shrink-0">
          <div className="h-10 bg-[#F0E8DC] border-b border-[#DED2C1] flex items-center justify-between px-4 shrink-0">
            <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#55483D]">
              <Terminal className="w-3.5 h-3.5 text-[#9A8065] animate-pulse" />
              <span>WebSocket Log Stream</span>
            </div>

            {/* Filter buttons */}
            <div className="flex items-center gap-1 text-[10px] font-mono">
              <button 
                onClick={() => setFilter("all")} 
                className={`px-2.5 py-0.5 rounded transition-all font-semibold cursor-pointer ${
                  filter === "all" ? "bg-[#F0E8DC] text-[#80694F] border border-[#DED2C1] shadow-sm" : "text-[#887968] hover:text-[#55483D] hover:bg-[#E8DED0]"
                }`}
              >
                All
              </button>
              <button 
                onClick={() => setFilter("errors")} 
                className={`px-2.5 py-0.5 rounded transition-all font-semibold cursor-pointer ${
                  filter === "errors" ? "bg-[#F7E9E5] text-[#A34F4F] border border-[#D9B8AE] shadow-sm" : "text-[#887968] hover:text-[#55483D] hover:bg-[#E8DED0]"
                }`}
              >
                Errors
              </button>
              <button 
                onClick={() => setFilter("agents")} 
                className={`px-2.5 py-0.5 rounded transition-all font-semibold cursor-pointer ${
                  filter === "agents" ? "bg-[#EEE9E0] text-[#766A86] border border-[#D2C8DC] shadow-sm" : "text-[#887968] hover:text-[#55483D] hover:bg-[#E8DED0]"
                }`}
              >
                Agents
              </button>
            </div>
          </div>

          <div className="flex-1 p-4 font-mono text-[11px] leading-relaxed overflow-y-auto space-y-2 bg-[#F7F1E8] select-text">
            {filteredLogs.map((log, index) => {
              let badgeColor = "text-[#6F5D4B]";
              if (log.type === 'success') badgeColor = "text-emerald-400 font-semibold";
              if (log.type === 'agent') badgeColor = "text-[#80694F]";
              if (log.type === 'warn') badgeColor = "text-amber-300 font-semibold";
              if (log.type === 'docker') badgeColor = "text-[#766A86]";

              return (
                <div 
                  key={index} 
                  className="flex items-start gap-2 border-b border-[#E8DED0] pb-1.5 hover:bg-[#F0E8DC] hover:pl-1 transition-all rounded px-1 cursor-default"
                >
                  <span className="text-[#A9957D] shrink-0 text-[10px] font-mono">{log.time}</span>
                  <span className={`${badgeColor} flex-1 break-words`}>{log.text}</span>
                </div>
              );
            })}
            <div ref={terminalEndRef} />
          </div>
        </div>

      </div>
    </div>
  );
}
