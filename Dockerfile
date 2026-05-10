FROM python:3.11-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc g++ git && \
    rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir numpy cython setuptools

RUN git clone --depth 1 https://github.com/gprMax/gprMax.git /tmp/gprmax && \
    sed -i "s/-march=native/-march=x86-64/g" /tmp/gprmax/setup.py && \
    pip install --no-build-isolation --no-cache-dir /tmp/gprmax && \
    rm -rf /tmp/gprmax

RUN pip install --no-cache-dir fastapi uvicorn jinja2 h5py

FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && \
    rm -rf /var/lib/apt/lists/*

COPY --from=builder /usr/local/lib/python3.11/site-packages /usr/local/lib/python3.11/site-packages
COPY --from=builder /usr/local/bin/uvicorn /usr/local/bin/uvicorn

WORKDIR /app
COPY main.py .
COPY static/ static/
COPY templates/ templates/

EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
