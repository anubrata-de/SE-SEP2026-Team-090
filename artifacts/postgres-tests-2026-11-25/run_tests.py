from pathlib import Path
from datetime import datetime, timezone
import os
import subprocess
import sys
import psycopg
from psycopg import sql

output = Path(__file__).resolve().parent
source = Path('/private/tmp/mentor-postgres-main-20261125/backend')
db_name = 'mentor_main_20261125_' + datetime.now().strftime('%H%M%S') + '_test'
with psycopg.connect('host=localhost dbname=postgres', autocommit=True) as admin:
    admin.execute(sql.SQL('CREATE DATABASE {} OWNER mentor_connect').format(sql.Identifier(db_name)))
url = f'postgresql+psycopg://mentor_connect@localhost:5432/{db_name}'
with psycopg.connect(f'host=localhost dbname={db_name} user=mentor_connect') as connection:
    version = connection.execute('SELECT version()').fetchone()[0]
env = dict(os.environ, TEST_DATABASE_URL=url, USE_MOCK_DATA='false', PYTHONPATH=str(source), COLUMNS='160')
command = [sys.executable, '-m', 'pytest', '-o', 'addopts=', '-vv', '-ra', '--color=no', '--tb=short', '--junitxml=' + str(output / 'results.xml')]
with (output / 'execution.log').open('w') as log:
    def emit(line):
        print(line, flush=True)
        log.write(line + '\n')
        log.flush()
    emit('PostgreSQL integration test execution — team upstream/main')
    emit('Commit: 7538ff71988850eb4b60ab801a448a05b5ae020b')
    emit('Started: ' + datetime.now(timezone.utc).isoformat())
    emit('Database: ' + db_name + ' (new, isolated test database)')
    emit('Server: ' + version)
    emit('USE_MOCK_DATA=false; Google identity provider simulated by test fixtures')
    emit('Command: ' + ' '.join(command))
    emit('')
    process = subprocess.Popen(command, cwd=source, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for line in process.stdout:
        emit(line.rstrip('\n'))
    code = process.wait()
    emit('')
    emit('Exit code: ' + str(code))
    emit('Finished: ' + datetime.now(timezone.utc).isoformat())
sys.exit(code)
