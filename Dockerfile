FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 FIONA_DATEN=/data
WORKDIR /app
RUN useradd -u 10003 -m fiona && mkdir /data && chown fiona:fiona /data
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py push.py ./
COPY web web
USER fiona
EXPOSE 8780
CMD ["python", "server.py"]
