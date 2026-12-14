resource "scaleway_vpc_private_network" "tp" {
  name = "pn-${var.equipe}"
}

resource "scaleway_k8s_cluster" "lol" {
  name                        = "lol-${var.equipe}"
  type                        = "kapsule"
  cni                         = "cilium"
  version                     = var.version_k8s
  private_network_id          = scaleway_vpc_private_network.tp.id
  delete_additional_resources = false
}

resource "scaleway_k8s_pool" "workers" {
  cluster_id  = scaleway_k8s_cluster.lol.id
  name        = "workers-${var.equipe}"
  node_type   = "DEV1-M"
  # Kapsule's autoscaler adds a worker when a relay pod stays Pending (max one relay per node).
  size        = 1
  min_size    = 1
  max_size    = 3
  autoscaling = true
  # Local disk of the DEV1-M: no Block Storage permission needed.
  root_volume_type = "l_ssd"
  # Pods are rescheduled on the new node before the old one goes away.
  wait_for_pool_ready = true

  # The autoscaler owns size after creation.
  lifecycle {
    ignore_changes = [size]
  }
}

# Managed PostgreSQL on the cluster's private network: shared state of the API pods.
resource "random_password" "db" {
  length           = 24
  special          = true
  override_special = "-_"
  min_lower        = 1
  min_upper        = 1
  min_numeric      = 1
  min_special      = 1
}

resource "scaleway_rdb_instance" "db" {
  name           = "lol-db-${var.equipe}"
  node_type      = "DB-DEV-S"
  engine         = "PostgreSQL-16"
  is_ha_cluster  = false
  disable_backup = true
  user_name      = "lolwatch"
  password       = random_password.db.result

  # Private endpoint only: reachable from the cluster, not from the Internet.
  private_network {
    pn_id       = scaleway_vpc_private_network.tp.id
    enable_ipam = true
  }
}

resource "scaleway_rdb_database" "lol" {
  instance_id = scaleway_rdb_instance.db.id
  name        = "lolwatch"
}

resource "scaleway_rdb_privilege" "lol" {
  instance_id   = scaleway_rdb_instance.db.id
  user_name     = scaleway_rdb_instance.db.user_name
  database_name = scaleway_rdb_database.lol.name
  permission    = "all"
}

# Public registry namespace: the cluster pulls the API image without imagePullSecrets.
resource "scaleway_registry_namespace" "lol" {
  name      = "lol-${var.equipe}"
  is_public = true
}
