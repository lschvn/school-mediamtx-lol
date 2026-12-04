# Kapsule puts the nodes behind a "Kapsule default security group" that drops all inbound
# traffic. We open only what the public must reach on the nodes:
#   30080/tcp  API (Service NodePort)
#   8889/tcp   MediaMTX WHIP/WHEP (hostPort of the relay pods)
#   8189/udp   WebRTC media (hostPort), 8189/tcp as fallback
data "scaleway_instance_security_group" "kapsule" {
  name       = "Kapsule default security group"
  zone       = var.zone
  depends_on = [scaleway_k8s_pool.workers]
}

resource "scaleway_instance_security_group_rules" "kapsule" {
  security_group_id = data.scaleway_instance_security_group.kapsule.id

  dynamic "inbound_rule" {
    for_each = [
      { protocol = "TCP", port = 30080 },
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
