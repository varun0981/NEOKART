{{/*
Expand the name of the chart.
*/}}
{{- define "neokart.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "neokart.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "neokart.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Standard chart-level selector labels.
*/}}
{{- define "neokart.selectorLabels" -}}
app.kubernetes.io/name: {{ include "neokart.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Standard chart-level labels.
*/}}
{{- define "neokart.labels" -}}
helm.sh/chart: {{ include "neokart.chart" . }}
{{ include "neokart.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: neokart
{{- end }}

{{/*
Component-level selector labels. Pass (dict "root" $ "component" "<name>").
*/}}
{{- define "neokart.componentSelectorLabels" -}}
{{ include "neokart.selectorLabels" .root }}
app.kubernetes.io/component: {{ .component }}
{{- end }}

{{/*
Component-level labels. Pass (dict "root" $ "component" "<name>").
*/}}
{{- define "neokart.componentLabels" -}}
helm.sh/chart: {{ include "neokart.chart" .root }}
{{ include "neokart.componentSelectorLabels" . }}
{{- if .root.Chart.AppVersion }}
app.kubernetes.io/version: {{ .root.Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
app.kubernetes.io/part-of: neokart
{{- end }}

{{/*
Resolve ConfigMap and Secret names.
*/}}
{{- define "neokart.configMapName" -}}
neokart-config
{{- end }}

{{- define "neokart.secretName" -}}
{{- if .Values.secrets.existingSecret -}}
{{- .Values.secrets.existingSecret -}}
{{- else -}}
{{- default "neokart-secrets" .Values.secrets.name -}}
{{- end -}}
{{- end }}

{{/*
Build full container image reference. Pass (dict "root" $ "workload" $workload).
*/}}
{{- define "neokart.image" -}}
{{- $registry := .workload.registry | default .root.Values.image.registry -}}
{{- $tag := .workload.tag | default .root.Values.image.tag -}}
{{- if $registry -}}
{{- printf "%s/%s:%s" ($registry | trimSuffix "/") .workload.repository $tag -}}
{{- else -}}
{{- printf "%s:%s" .workload.repository $tag -}}
{{- end -}}
{{- end }}
