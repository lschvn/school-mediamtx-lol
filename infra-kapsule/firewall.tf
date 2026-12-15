# Kapsule puts the nodes behind a "Kapsule default security group" that drops all inbound
# traffic. We open only what the public must reach on the nodes:
#   30080/tcp  API (Service NodePort)
#   30300/tcp  Grafana (Service NodePort, admin password from the grafana-admin Secret)
#   8889/tcp   MediaMTX WHIP/WHEP (hostPort of the relay pods)
#   8189/udp   WebRTC media (hostPort), 8189/tcp as fallback
# Several Kapsule clusters in the same project share that security group name: take the one
# attached to a node of OUR pool, so we never rewrite another team's rules.
data "scaleway_instance_server" "worker" {
  name = scaleway_k8s_pool.workers.nodes[0].name
  zone = var.zone
}

resource "scaleway_instance_security_group_rules" "kapsule" {
  security_group_id = data.scaleway_instance_server.worker.security_group_id

  dynamic "inbound_rule" {
    for_each = [
      { protocol = "TCP", port = 30080 },
      { protocol = "TCP", port = 30300 },
      { protocol = "TCP", port = 8889 },
      { protocol = "UDP", port = 8189 },
      { protocol = "TCP", port = 8189 },
    ]
    content {
      action   = "accept"
      protocol = inbound_rule.value.protocol
      port     = inbound_rule.value.port
      ip_range = "0.0.0.0/0"
    }
  }
}
