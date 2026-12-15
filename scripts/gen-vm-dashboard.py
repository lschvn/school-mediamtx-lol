# Builds monitoring/grafana/dashboards/lol-watch.json, the dashboard of the single-VM deployment.
# Run after editing: python scripts/gen-vm-dashboard.py
import json
import os

GREEN, GREEN_HI, WARN, LILAC = '#3cc98a', '#7fe0b2', '#ffb547', '#a99cf0'
DS = {'type': 'prometheus', 'uid': 'prometheus'}
CTN = 'name!=""'
NET = 'device!~"lo|veth.*|br-.*|docker.*"'

panels = []
y = 0


def add(panel, h, x, w):
    panel['id'] = len(panels) + 1
    panel['gridPos'] = {'h': h, 'w': w, 'x': x, 'y': y}
    panels.append(panel)


def row(title):
    global y
    add({'type': 'row', 'title': title, 'collapsed': False, 'panels': []}, 1, 0, 24)
    y += 1


def stat(x, w, title, expr, unit='none', color=GREEN, desc=''):
    defaults = {'unit': unit, 'color': {'mode': 'fixed', 'fixedColor': color}, 'noValue': '0'}
    if unit == 'none':
        defaults['decimals'] = 0
    add({'type': 'stat', 'title': title, 'description': desc, 'datasource': DS,
         'targets': [{'refId': 'A', 'expr': expr, 'datasource': DS}],
         'fieldConfig': {'defaults': defaults, 'overrides': []},
         'options': {'reduceOptions': {'calcs': ['lastNotNull'], 'fields': '', 'values': False},
                     'colorMode': 'value', 'graphMode': 'area', 'textMode': 'value', 'justifyMode': 'center'}}, 4, x, w)


def ts(x, w, title, targets, unit='none', h=8, stack=False, desc=''):
    add({'type': 'timeseries', 'title': title, 'description': desc, 'datasource': DS,
         'targets': [{'refId': chr(65 + i), 'expr': e, 'legendFormat': l, 'datasource': DS} for i, (e, l) in enumerate(targets)],
         'fieldConfig': {'defaults': {'unit': unit, 'min': 0, 'color': {'mode': 'palette-classic'},
                                      'custom': {'lineWidth': 2, 'fillOpacity': 18, 'gradientMode': 'opacity', 'showPoints': 'never',
                                                 'spanNulls': True, 'stacking': {'mode': 'normal' if stack else 'none', 'group': 'A'}}},
                         'overrides': []},
         'options': {'legend': {'displayMode': 'list', 'placement': 'bottom', 'showLegend': True},
                     'tooltip': {'mode': 'multi', 'sort': 'desc'}}}, h, x, w)


def next_line(h):
    global y
    y += h


row('En ce moment')
stat(0, 4, 'PC de stream en ligne', 'lol_agents{state="online"}', desc='Agents connectés à l’API')
stat(4, 4, 'PC en diffusion', 'lol_agents{state="busy"}', color=GREEN_HI)
stat(8, 4, 'Sessions en direct', 'lol_sessions{status="streaming"}')
stat(12, 4, 'Débit vidéo sortant', 'lol_relay_bps', unit='bps', desc='8 × rate(paths_outbound_bytes) : ce que le relais envoie aux téléphones')
stat(16, 4, 'CPU du serveur', '100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[2m])))', unit='percent', color=WARN)
stat(20, 4, 'Mémoire du serveur', '100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)', unit='percent', color=LILAC)
next_line(4)

row('Vidéo (MediaMTX)')
ts(0, 12, 'Débit vidéo du relais (bit/s)', [('lol_relay_bps', 'sortant (vers les téléphones)'),
                                              ('8 * sum(rate(paths_inbound_bytes[1m])) or vector(0)', 'entrant (depuis OBS)')], unit='bps')
ts(12, 6, 'Flux publiés', [('count(paths{state="ready"}) or vector(0)', 'flux prêts')])
ts(18, 6, 'Lecteurs connectés', [('sum(paths_readers) or vector(0)', 'lecteurs')])
next_line(8)

row('Application (API)')
ts(0, 8, 'Sessions par statut', [('lol_sessions', '{{status}}')], stack=True)
ts(8, 8, 'PC de stream', [('lol_agents{state="online"}', 'en ligne'), ('lol_agents{state="busy"}', 'en diffusion')])
ts(16, 8, 'Requêtes HTTP par route (req/s)', [('sum by (route) (rate(lol_http_requests_total[2m]))', '{{route}}')], unit='reqps')
next_line(8)
ts(0, 8, 'Erreurs HTTP (req/s)', [('sum by (status) (rate(lol_http_requests_total{status=~"[45].."}[2m]))', '{{status}}')], unit='reqps')
ts(8, 8, 'Temps de réponse moyen', [('sum by (route) (rate(lol_http_request_seconds_total[2m])) / sum by (route) (rate(lol_http_requests_total[2m]))', '{{route}}')], unit='s')
ts(16, 8, 'Processus API', [('1000 * rate(process_cpu_seconds_total{job="api"}[2m])', 'CPU (millicœurs)')])
next_line(8)

row('Serveur (VM)')
ts(0, 8, 'CPU du serveur (%)', [('100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[2m])))', 'CPU utilisé')], unit='percent')
ts(8, 8, 'Mémoire du serveur', [('node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes', 'utilisée'),
                                 ('node_memory_MemTotal_bytes', 'totale')], unit='bytes')
ts(16, 8, 'Réseau du serveur (bit/s)', [(f'8 * sum(rate(node_network_transmit_bytes_total{{{NET}}}[1m]))', 'envoyé'),
                                         (f'8 * sum(rate(node_network_receive_bytes_total{{{NET}}}[1m]))', 'reçu')], unit='bps')
next_line(8)
ts(0, 12, 'Disque utilisé (%)', [('100 * (1 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"})', 'disque /')], unit='percent', h=6)
ts(12, 12, 'Charge du serveur (load 1 min)', [('node_load1', 'load1')], h=6)
next_line(6)

row('Conteneurs (cAdvisor)')
ts(0, 8, 'CPU par conteneur (millicœurs)', [(f'1000 * sum by (name) (rate(container_cpu_usage_seconds_total{{{CTN}}}[2m]))', '{{name}}')])
ts(8, 8, 'Mémoire par conteneur', [(f'sum by (name) (container_memory_working_set_bytes{{{CTN}}})', '{{name}}')], unit='bytes')
ts(16, 8, 'Réseau envoyé par conteneur (bit/s)', [(f'8 * sum by (name) (rate(container_network_transmit_bytes_total{{{CTN}}}[1m]))', '{{name}}')], unit='bps')
next_line(8)

row('Collecte Prometheus')
ts(0, 24, 'Cibles joignables (1 = OK)', [('up', '{{job}}')], h=5)
next_line(5)

dashboard = {'uid': 'lol-watch', 'title': 'LoL Watch', 'tags': ['lol'], 'timezone': 'browser', 'schemaVersion': 41, 'version': 1,
             'refresh': '10s', 'time': {'from': 'now-30m', 'to': 'now'}, 'editable': False, 'graphTooltip': 1,
             'panels': panels, 'templating': {'list': []}, 'annotations': {'list': []}}
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'monitoring', 'grafana', 'dashboards', 'lol-watch.json')
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'w', encoding='utf-8', newline='\n') as f:
    f.write(json.dumps(dashboard, ensure_ascii=False, indent=2) + '\n')
print(sum(p['type'] != 'row' for p in panels), 'panels')
