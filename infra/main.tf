locals {
  name = "lolwatch-${var.team_id}"
  # Public ports: web app (80, and 3000 for the agent/app), MediaMTX WebRTC (HTTP), WebRTC media (TCP + UDP),
  # Grafana (3001, read-only for visitors, embedded in the web app)
  public_tcp_ports = [80, 3000, 3001, 8889, 8189]
  public_udp_ports = [8189]
}

resource "scaleway_instance_ip" "public" {}

resource "scaleway_instance_security_group" "web" {
  name                    = local.name
  inbound_default_policy  = "drop"
  outbound_default_policy = "accept"

  inbound_rule {
    action   = "accept"
    protocol = "TCP"
    port     = 22
    ip_range = var.admin_cidr
  }

  dynamic "inbound_rule" {
    for_each = local.public_tcp_ports
    content {
      action   = "accept"
      protocol = "TCP"
      port     = inbound_rule.value
    }
  }

  dynamic "inbound_rule" {
    for_each = local.public_udp_ports
    content {
      action   = "accept"
      protocol = "UDP"
      port     = inbound_rule.value
    }
  }
}

resource "scaleway_instance_server" "relay" {
  name              = local.name
  type              = var.instance_type
  image             = "ubuntu_noble"
  ip_id             = scaleway_instance_ip.public.id
  security_group_id = scaleway_instance_security_group.web.id
  tags              = ["lolwatch", var.team_id]

  # Local SSD included with DEV1-M (40 GB): only needs Instances permissions.
  # The course suggests SBS 20 GB / 5000 IOPS, which needs BlockStorageFullAccess on the project.
  root_volume {
    volume_type           = "l_ssd"
    size_in_gb            = 40
    delete_on_termination = true
  }

  user_data = {
    "cloud-init" = templatefile("${path.module}/cloud-init.yaml", {
      host_ip      = scaleway_instance_ip.public.address
      repo_url     = var.repo_url
      repo_ref     = var.repo_ref
      riot_api_key = var.riot_api_key
      agent_token  = var.agent_token
      ssh_key      = trimspace(file(var.ssh_public_key_path))
    })
  }
}
