<#
.SYNOPSIS
  PH ID Studio - Windows Direct Print Helper (PrintTicket + WPF XPS)
  Bypasses browser print dialogs to print exact 300 DPI ID photo sheets
  with driver-native Glossy Photo Paper & High Quality settings
  (tailored for Canon PIXMA G-series such as G4770, Epson EcoTank, etc.).
#>
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('list', 'print', 'preferences', 'selftest')]
  [string]$Action,

  [string]$PrinterName = '',
  [string]$ImagePath = '',
  [string]$PaperId = 'A4',
  [double]$WidthMm = 210.0,
  [double]$HeightMm = 297.0,
  [string]$MediaTypeId = '',
  [string]$MediaTypeNs = '',
  [string]$QualityId = '',
  [string]$QualityNs = '',
  [int]$Copies = 1,
  [int]$Borderless = 0,
  [string]$JobName = 'PH ID Studio Sheet'
)

$ErrorActionPreference = 'Stop'

function Write-JsonResult {
  param([hashtable]$Payload, [int]$ExitCode = 0)
  $json = $Payload | ConvertTo-Json -Depth 8 -Compress
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Write-Output $json
  exit $ExitCode
}

function Get-SpoolerState {
  try {
    $svc = Get-Service -Name 'Spooler' -ErrorAction Stop
    return @{
      exists    = $true
      status    = $svc.Status.ToString()
      startType = $svc.StartType.ToString()
      running   = ($svc.Status -eq 'Running')
    }
  } catch {
    return @{
      exists    = $false
      status    = 'Unknown'
      startType = 'Unknown'
      running   = $false
    }
  }
}

function Load-PrintAssemblies {
  Add-Type -AssemblyName WindowsBase
  Add-Type -AssemblyName PresentationCore
  Add-Type -AssemblyName PresentationFramework
  Add-Type -AssemblyName ReachFramework
  Add-Type -AssemblyName System.Printing
}

function Split-QualifiedName {
  param(
    [string]$QName,
    [System.Xml.XmlElement]$ContextNode
  )
  if ([string]::IsNullOrWhiteSpace($QName)) {
    return @{ prefix = ''; local = ''; ns = '' }
  }
  $idx = $QName.IndexOf(':')
  if ($idx -gt 0) {
    $prefix = $QName.Substring(0, $idx)
    $local = $QName.Substring($idx + 1)
    $ns = ''
    if ($null -ne $ContextNode) {
      $ns = $ContextNode.GetNamespaceOfPrefix($prefix)
    }
    return @{ prefix = $prefix; local = $local; ns = [string]$ns }
  }
  return @{ prefix = ''; local = $QName; ns = '' }
}

function Get-OptionDisplayName {
  param(
    [System.Xml.XmlElement]$OptionNode,
    [string]$FallbackLocal
  )
  foreach ($child in $OptionNode.ChildNodes) {
    if ($child.NodeType -ne 'Element') { continue }
    if ($child.LocalName -eq 'Property') {
      $propName = [string]$child.GetAttribute('name')
      if ($propName -match '(^|:)DisplayName$') {
        foreach ($valNode in $child.ChildNodes) {
          if ($valNode.NodeType -eq 'Element' -and $valNode.LocalName -eq 'Value') {
            $txt = $valNode.InnerText.Trim()
            if ($txt.Length -gt 0) { return $txt }
          }
        }
      }
    }
  }
  # Fallback prettification for standard Print Schema names like PhotographicGlossy
  if ([string]::IsNullOrWhiteSpace($FallbackLocal)) { return 'Driver Default' }
  $pretty = [regex]::Replace($FallbackLocal, '([a-z0-9])([A-Z])', '$1 $2')
  return $pretty
}

function Get-ScoredPropertyInt {
  param(
    [System.Xml.XmlElement]$OptionNode,
    [string]$LocalPropName
  )
  foreach ($child in $OptionNode.ChildNodes) {
    if ($child.NodeType -ne 'Element') { continue }
    if ($child.LocalName -eq 'ScoredProperty') {
      $pName = [string]$child.GetAttribute('name')
      if ($pName -match "(^|:)$([regex]::Escape($LocalPropName))$") {
        foreach ($valNode in $child.ChildNodes) {
          if ($valNode.NodeType -eq 'Element' -and $valNode.LocalName -eq 'Value') {
            $parsed = 0
            if ([int]::TryParse($valNode.InnerText.Trim(), [ref]$parsed)) {
              return $parsed
            }
          }
        }
      }
    }
  }
  return 0
}

function Get-MediaScore {
  param([string]$Label, [string]$LocalName)
  $text = "$Label $LocalName".ToLowerInvariant()
  # Canon PIXMA G4770 gold standard for Quaff 230gsm Waterproof Glossy (disables Pigment Black PGBK)
  if ($text -match 'plus\s*glossy\s*ii|photopaperplusglossyii|photopaperplusglossy2|plusglossy2') { return 100 }
  if ($text -match 'pro\s*platinum|ultra\s*glossy|premium\s*glossy') { return 95 }
  if ($text -match 'glossy\s*photo|photographic\s*glossy|photographicglossy') { return 90 }
  if ($text -match 'pro\s*luster|semi[\s-]*gloss|satin|luster|lustre') { return 75 }
  if ($text -match 'glossy') { return 85 }
  if ($text -match 'photo.*matte|matte\s*photo|photographicmatte') { return 45 }
  if ($text -match 'photo') { return 60 }
  if ($text -match 'plain|standard|bond') { return -50 }
  return 0
}

function Get-QualityScore {
  param([string]$Label, [string]$LocalName)
  $text = "$Label $LocalName".ToLowerInvariant()
  if ($text -match 'photographic|best|fine|maximum|high') {
    if ($text -match 'photographic') { return 100 }
    if ($text -match '^high$|\bhigh\b') { return 95 }
    if ($text -match 'best|fine') { return 90 }
    return 85
  }
  if ($text -match 'standard|normal|automatic') { return 40 }
  if ($text -match 'draft|fast|economy') { return -50 }
  return 10
}

function Parse-CapabilitiesXml {
  param([string]$XmlText)
  $result = @{
    mediaTypes           = @()
    qualities            = @()
    paperSizes           = @()
    borderlessOptions    = @()
    qualityFeatureName   = 'psk:PageOutputQuality'
    recommendedMediaId   = ''
    recommendedMediaNs   = ''
    recommendedQualityId = ''
    recommendedQualityNs = ''
  }

  if ([string]::IsNullOrWhiteSpace($XmlText)) { return $result }

  try {
    $doc = New-Object System.Xml.XmlDocument
    $doc.LoadXml($XmlText)
  } catch {
    return $result
  }

  $features = $doc.SelectNodes('//*[local-name()="Feature"]')
  if ($null -eq $features) { return $result }

  $mediaList = New-Object System.Collections.ArrayList
  $qualityList = New-Object System.Collections.ArrayList
  $sizeList = New-Object System.Collections.ArrayList
  $borderlessList = New-Object System.Collections.ArrayList

  foreach ($feat in $features) {
    $featQName = [string]$feat.GetAttribute('name')
    $featInfo = Split-QualifiedName -QName $featQName -ContextNode $feat
    $featLocal = $featInfo.local

    if ($featLocal -eq 'PageMediaType') {
      foreach ($opt in $feat.ChildNodes) {
        if ($opt.NodeType -ne 'Element' -or $opt.LocalName -ne 'Option') { continue }
        $optQName = [string]$opt.GetAttribute('name')
        if ([string]::IsNullOrWhiteSpace($optQName)) { continue }
        $optInfo = Split-QualifiedName -QName $optQName -ContextNode $opt
        $label = Get-OptionDisplayName -OptionNode $opt -FallbackLocal $optInfo.local
        $score = Get-MediaScore -Label $label -LocalName $optInfo.local
        $lower = "$label $($optInfo.local)".ToLowerInvariant()
        $category = 'other'
        if ($lower -match 'plain|bond') { $category = 'plain' }
        elseif ($lower -match 'gloss|luster|lustre|satin|platinum') { $category = 'glossy' }
        elseif ($lower -match 'matte') { $category = 'matte' }
        elseif ($lower -match 'photo') { $category = 'photo' }

        [void]$mediaList.Add(@{
          id       = $optInfo.local
          ns       = $optInfo.ns
          qname    = $optQName
          label    = $label
          category = $category
          score    = $score
        })
      }
    }
    elseif ($featLocal -eq 'PageOutputQuality' -or $featLocal -eq 'OutputQuality') {
      if ($qualityList.Count -eq 0) {
        $result.qualityFeatureName = $featQName
        foreach ($opt in $feat.ChildNodes) {
          if ($opt.NodeType -ne 'Element' -or $opt.LocalName -ne 'Option') { continue }
          $optQName = [string]$opt.GetAttribute('name')
          if ([string]::IsNullOrWhiteSpace($optQName)) { continue }
          $optInfo = Split-QualifiedName -QName $optQName -ContextNode $opt
          $label = Get-OptionDisplayName -OptionNode $opt -FallbackLocal $optInfo.local
          $score = Get-QualityScore -Label $label -LocalName $optInfo.local
          [void]$qualityList.Add(@{
            id    = $optInfo.local
            ns    = $optInfo.ns
            qname = $optQName
            label = $label
            score = $score
          })
        }
      }
    }
    elseif ($featLocal -eq 'PageMediaSize') {
      foreach ($opt in $feat.ChildNodes) {
        if ($opt.NodeType -ne 'Element' -or $opt.LocalName -ne 'Option') { continue }
        $optQName = [string]$opt.GetAttribute('name')
        if ([string]::IsNullOrWhiteSpace($optQName)) { continue }
        $optInfo = Split-QualifiedName -QName $optQName -ContextNode $opt
        $label = Get-OptionDisplayName -OptionNode $opt -FallbackLocal $optInfo.local
        $wUm = Get-ScoredPropertyInt -OptionNode $opt -LocalPropName 'MediaSizeWidth'
        $hUm = Get-ScoredPropertyInt -OptionNode $opt -LocalPropName 'MediaSizeHeight'
        [void]$sizeList.Add(@{
          id       = $optInfo.local
          ns       = $optInfo.ns
          qname    = $optQName
          label    = $label
          widthMm  = [math]::Round($wUm / 1000.0, 2)
          heightMm = [math]::Round($hUm / 1000.0, 2)
        })
      }
    }
    elseif ($featLocal -eq 'PageBorderless') {
      foreach ($opt in $feat.ChildNodes) {
        if ($opt.NodeType -ne 'Element' -or $opt.LocalName -ne 'Option') { continue }
        $optQName = [string]$opt.GetAttribute('name')
        if ([string]::IsNullOrWhiteSpace($optQName)) { continue }
        $optInfo = Split-QualifiedName -QName $optQName -ContextNode $opt
        $label = Get-OptionDisplayName -OptionNode $opt -FallbackLocal $optInfo.local
        [void]$borderlessList.Add(@{
          id    = $optInfo.local
          ns    = $optInfo.ns
          qname = $optQName
          label = $label
        })
      }
    }
  }

  # Sort media types: best glossy first, then other photo, matte, other, plain last
  $sortedMedia = @($mediaList | Sort-Object @{ Expression = { $_.score }; Descending = $true }, @{ Expression = { $_.label }; Ascending = $true })
  $sortedQuality = @($qualityList | Sort-Object @{ Expression = { $_.score }; Descending = $true }, @{ Expression = { $_.label }; Ascending = $true })

  if ($sortedMedia.Count -gt 0 -and $sortedMedia[0].score -gt 0) {
    $result.recommendedMediaId = $sortedMedia[0].id
    $result.recommendedMediaNs = $sortedMedia[0].ns
  }
  if ($sortedQuality.Count -gt 0 -and $sortedQuality[0].score -gt 0) {
    $result.recommendedQualityId = $sortedQuality[0].id
    $result.recommendedQualityNs = $sortedQuality[0].ns
  }

  $result.mediaTypes = [object[]]@($sortedMedia)
  $result.qualities = [object[]]@($sortedQuality)
  $result.paperSizes = [object[]]@($sizeList)
  $result.borderlessOptions = [object[]]@($borderlessList)
  return $result
}

function Find-MatchingPaperSizeOption {
  param(
    [array]$PaperSizes,
    [string]$TargetPaperId,
    [double]$TargetWidthMm,
    [double]$TargetHeightMm
  )
  if ($null -eq $PaperSizes -or $PaperSizes.Count -eq 0) { return $null }

  # 1. Exact standard Print Schema name match first
  $preferredNames = @()
  if ($TargetPaperId -eq 'A4') {
    $preferredNames = @('ISOA4', 'A4')
  } elseif ($TargetPaperId -eq '5R') {
    $preferredNames = @('NorthAmerica5x7', 'Japan2LPhoto', '5x7', '5R')
  } elseif ($TargetPaperId -eq '4R') {
    $preferredNames = @('NorthAmerica4x6', 'JapanLPhoto', '4x6', '4R')
  }

  foreach ($pref in $preferredNames) {
    foreach ($sz in $PaperSizes) {
      if ($sz.id -ieq $pref) { return $sz }
    }
  }

  # 2. Match by exact physical dimensions in mm (within 2.5 mm tolerance)
  $bestMatch = $null
  $bestDiff = 9999.0
  foreach ($sz in $PaperSizes) {
    if ($sz.widthMm -le 0 -or $sz.heightMm -le 0) { continue }
    $diff = [math]::Abs($sz.widthMm - $TargetWidthMm) + [math]::Abs($sz.heightMm - $TargetHeightMm)
    if ($diff -lt $bestDiff -and $diff -le 4.5) {
      $bestDiff = $diff
      $bestMatch = $sz
    }
  }
  if ($null -ne $bestMatch) { return $bestMatch }

  # 3. Label fallback (e.g. "4\"x6\" 10x15cm", "5\"x7\" 13x18cm", "A4")
  foreach ($sz in $PaperSizes) {
    $lbl = "$($sz.label) $($sz.id)".ToLowerInvariant()
    if ($TargetPaperId -eq 'A4' -and $lbl -match '\ba4\b') { return $sz }
    if ($TargetPaperId -eq '5R' -and $lbl -match '5\s*["x×]\s*7|5r|13\s*x\s*18') { return $sz }
    if ($TargetPaperId -eq '4R' -and $lbl -match '4\s*["x×]\s*6|4r|10\s*x\s*15') { return $sz }
  }
  return $null
}

function Set-PrintTicketFeatureOption {
  param(
    [System.Xml.XmlDocument]$Doc,
    [string]$FeatureLocalName,
    [string]$OptionLocalName,
    [string]$OptionNamespaceUri
  )
  if ([string]::IsNullOrWhiteSpace($OptionLocalName)) { return }

  $psfNs = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework'
  $pskNs = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords'
  $root = $Doc.DocumentElement

  # Ensure psk prefix exists on root
  $pskPrefix = $root.GetPrefixOfNamespace($pskNs)
  if ([string]::IsNullOrWhiteSpace($pskPrefix)) {
    $pskPrefix = 'psk'
    $root.SetAttribute('xmlns:psk', $pskNs)
  }

  # Ensure psf prefix exists on root
  $psfPrefix = $root.GetPrefixOfNamespace($psfNs)
  if ([string]::IsNullOrWhiteSpace($psfPrefix)) {
    $psfPrefix = 'psf'
    $root.SetAttribute('xmlns:psf', $psfNs)
  }

  # Resolve option prefix for OptionNamespaceUri
  $optPrefix = $pskPrefix
  if (-not [string]::IsNullOrWhiteSpace($OptionNamespaceUri) -and $OptionNamespaceUri -ne $pskNs) {
    $existingPrefix = $root.GetPrefixOfNamespace($OptionNamespaceUri)
    if (-not [string]::IsNullOrWhiteSpace($existingPrefix)) {
      $optPrefix = $existingPrefix
    } else {
      $optPrefix = 'phid0'
      $counter = 0
      while (-not [string]::IsNullOrWhiteSpace($root.GetNamespaceOfPrefix($optPrefix))) {
        $counter++
        $optPrefix = "phid$counter"
      }
      $root.SetAttribute("xmlns:$optPrefix", $OptionNamespaceUri)
    }
  }

  # Remove any existing top-level Feature with same local name
  $toRemove = @()
  foreach ($child in $root.ChildNodes) {
    if ($child.NodeType -eq 'Element' -and $child.LocalName -eq 'Feature') {
      $fName = [string]$child.GetAttribute('name')
      if ($fName -match "(^|:)$([regex]::Escape($FeatureLocalName))$") {
        $toRemove += $child
      }
    }
  }
  foreach ($node in $toRemove) {
    [void]$root.RemoveChild($node)
  }

  $featEl = $Doc.CreateElement($psfPrefix, 'Feature', $psfNs)
  $featEl.SetAttribute('name', "${pskPrefix}:${FeatureLocalName}")
  $optEl = $Doc.CreateElement($psfPrefix, 'Option', $psfNs)
  $optEl.SetAttribute('name', "${optPrefix}:${OptionLocalName}")
  [void]$featEl.AppendChild($optEl)
  [void]$root.AppendChild($featEl)
}

function Set-PrintTicketCopies {
  param(
    [System.Xml.XmlDocument]$Doc,
    [int]$CopyCount
  )
  $psfNs = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework'
  $pskNs = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords'
  $xsiNs = 'http://www.w3.org/2001/XMLSchema-instance'
  $xsdNs = 'http://www.w3.org/2001/XMLSchema'
  $root = $Doc.DocumentElement

  $psfPrefix = $root.GetPrefixOfNamespace($psfNs)
  if ([string]::IsNullOrWhiteSpace($psfPrefix)) { $psfPrefix = 'psf'; $root.SetAttribute('xmlns:psf', $psfNs) }
  $pskPrefix = $root.GetPrefixOfNamespace($pskNs)
  if ([string]::IsNullOrWhiteSpace($pskPrefix)) { $pskPrefix = 'psk'; $root.SetAttribute('xmlns:psk', $pskNs) }
  $xsiPrefix = $root.GetPrefixOfNamespace($xsiNs)
  if ([string]::IsNullOrWhiteSpace($xsiPrefix)) { $xsiPrefix = 'xsi'; $root.SetAttribute('xmlns:xsi', $xsiNs) }
  $xsdPrefix = $root.GetPrefixOfNamespace($xsdNs)
  if ([string]::IsNullOrWhiteSpace($xsdPrefix)) { $xsdPrefix = 'xsd'; $root.SetAttribute('xmlns:xsd', $xsdNs) }

  $toRemove = @()
  foreach ($child in $root.ChildNodes) {
    if ($child.NodeType -eq 'Element' -and $child.LocalName -eq 'ParameterInit') {
      $pName = [string]$child.GetAttribute('name')
      if ($pName -match '(^|:)JobCopiesAllDocuments$') {
        $toRemove += $child
      }
    }
  }
  foreach ($node in $toRemove) { [void]$root.RemoveChild($node) }

  $paramEl = $Doc.CreateElement($psfPrefix, 'ParameterInit', $psfNs)
  $paramEl.SetAttribute('name', "${pskPrefix}:JobCopiesAllDocuments")
  $valEl = $Doc.CreateElement($psfPrefix, 'Value', $psfNs)
  [void]$valEl.SetAttribute('type', $xsiNs, "${xsdPrefix}:integer")
  $valEl.InnerText = [string]([math]::Max(1, [math]::Min(20, $CopyCount)))
  [void]$paramEl.AppendChild($valEl)
  [void]$root.AppendChild($paramEl)
}

function Get-ConfirmedFeatureOption {
  param(
    [System.Xml.XmlDocument]$TicketDoc,
    [string]$FeatureLocalName
  )
  $root = $TicketDoc.DocumentElement
  foreach ($child in $root.ChildNodes) {
    if ($child.NodeType -eq 'Element' -and $child.LocalName -eq 'Feature') {
      $fName = [string]$child.GetAttribute('name')
      if ($fName -match "(^|:)$([regex]::Escape($FeatureLocalName))$") {
        foreach ($sub in $child.ChildNodes) {
          if ($sub.NodeType -eq 'Element' -and $sub.LocalName -eq 'Option') {
            $q = [string]$sub.GetAttribute('name')
            $info = Split-QualifiedName -QName $q -ContextNode $sub
            return $info.local
          }
        }
      }
    }
  }
  return ''
}

# =========================================================================
# ACTION: SELFTEST (Unit-tests Canon PIXMA G4770 PrintCapabilities + Ticket)
# =========================================================================
if ($Action -eq 'selftest') {
  $sampleCaps = @'
<?xml version="1.0" encoding="utf-8"?>
<psf:PrintCapabilities version="1"
  xmlns:psf="http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework"
  xmlns:psk="http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords"
  xmlns:ns0000="http://schemas.canon.com/printing/2010/g4070"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <psf:Feature name="psk:PageMediaType">
    <psf:Option name="psk:Plain"><psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">Plain Paper</psf:Value></psf:Property></psf:Option>
    <psf:Option name="ns0000:PhotoPaperPlusGlossyII"><psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">Photo Paper Plus Glossy II</psf:Value></psf:Property></psf:Option>
    <psf:Option name="ns0000:GlossyPhotoPaper"><psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">Glossy Photo Paper</psf:Value></psf:Property></psf:Option>
    <psf:Option name="psk:PhotographicMatte"><psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">Matte Photo Paper</psf:Value></psf:Property></psf:Option>
  </psf:Feature>
  <psf:Feature name="psk:PageOutputQuality">
    <psf:Option name="psk:Draft"><psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">Draft</psf:Value></psf:Property></psf:Option>
    <psf:Option name="psk:Normal"><psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">Standard</psf:Value></psf:Property></psf:Option>
    <psf:Option name="psk:High"><psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">High</psf:Value></psf:Property></psf:Option>
  </psf:Feature>
  <psf:Feature name="psk:PageMediaSize">
    <psf:Option name="psk:ISOA4">
      <psf:ScoredProperty name="psk:MediaSizeWidth"><psf:Value xsi:type="xsd:integer">210000</psf:Value></psf:ScoredProperty>
      <psf:ScoredProperty name="psk:MediaSizeHeight"><psf:Value xsi:type="xsd:integer">297000</psf:Value></psf:ScoredProperty>
      <psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">A4</psf:Value></psf:Property>
    </psf:Option>
    <psf:Option name="ns0000:Canon5x7">
      <psf:ScoredProperty name="psk:MediaSizeWidth"><psf:Value xsi:type="xsd:integer">127000</psf:Value></psf:ScoredProperty>
      <psf:ScoredProperty name="psk:MediaSizeHeight"><psf:Value xsi:type="xsd:integer">177800</psf:Value></psf:ScoredProperty>
      <psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">5"x7" 13x18cm</psf:Value></psf:Property>
    </psf:Option>
    <psf:Option name="ns0000:Canon4x6">
      <psf:ScoredProperty name="psk:MediaSizeWidth"><psf:Value xsi:type="xsd:integer">101600</psf:Value></psf:ScoredProperty>
      <psf:ScoredProperty name="psk:MediaSizeHeight"><psf:Value xsi:type="xsd:integer">152400</psf:Value></psf:ScoredProperty>
      <psf:Property name="psk:DisplayName"><psf:Value xsi:type="xsd:string">4"x6" 10x15cm</psf:Value></psf:Property>
    </psf:Option>
  </psf:Feature>
</psf:PrintCapabilities>
'@
  $parsed = Parse-CapabilitiesXml -XmlText $sampleCaps
  $matchA4 = Find-MatchingPaperSizeOption -PaperSizes $parsed.paperSizes -TargetPaperId 'A4' -TargetWidthMm 210 -TargetHeightMm 297
  $match5R = Find-MatchingPaperSizeOption -PaperSizes $parsed.paperSizes -TargetPaperId '5R' -TargetWidthMm 127 -TargetHeightMm 177.8
  $match4R = Find-MatchingPaperSizeOption -PaperSizes $parsed.paperSizes -TargetPaperId '4R' -TargetWidthMm 101.6 -TargetHeightMm 152.4

  $ticketXml = New-Object System.Xml.XmlDocument
  $ticketXml.LoadXml('<psf:PrintTicket version="1" xmlns:psf="http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework" xmlns:psk="http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords"></psf:PrintTicket>')
  Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageMediaType' -OptionLocalName $parsed.recommendedMediaId -OptionNamespaceUri $parsed.recommendedMediaNs
  Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageOutputQuality' -OptionLocalName $parsed.recommendedQualityId -OptionNamespaceUri $parsed.recommendedQualityNs
  Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageMediaSize' -OptionLocalName $match5R.id -OptionNamespaceUri $match5R.ns
  Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageBorderless' -OptionLocalName 'None' -OptionNamespaceUri ''
  Set-PrintTicketCopies -Doc $ticketXml -CopyCount 2

  Write-JsonResult -Payload @{
    ok                   = $true
    recommendedMediaId   = $parsed.recommendedMediaId
    recommendedMediaNs   = $parsed.recommendedMediaNs
    recommendedQualityId = $parsed.recommendedQualityId
    matchedA4            = $matchA4.id
    matched5R            = $match5R.id
    matched4R            = $match4R.id
    ticketMedia          = (Get-ConfirmedFeatureOption -TicketDoc $ticketXml -FeatureLocalName 'PageMediaType')
    ticketQuality        = (Get-ConfirmedFeatureOption -TicketDoc $ticketXml -FeatureLocalName 'PageOutputQuality')
    ticketSize           = (Get-ConfirmedFeatureOption -TicketDoc $ticketXml -FeatureLocalName 'PageMediaSize')
    ticketBorderless     = (Get-ConfirmedFeatureOption -TicketDoc $ticketXml -FeatureLocalName 'PageBorderless')
  }
}

# =========================================================================
# ACTION: PREFERENCES (Opens official Windows / Canon Driver Preferences)
# =========================================================================
if ($Action -eq 'preferences') {
  $spooler = Get-SpoolerState
  if (-not $spooler.running) {
    Write-JsonResult -Payload @{
      ok    = $false
      error = "Windows Print Spooler service is stopped ($($spooler.status)). Start the Print Spooler service on this PC first."
    } -ExitCode 0
  }
  if ([string]::IsNullOrWhiteSpace($PrinterName)) {
    Write-JsonResult -Payload @{ ok = $false; error = 'PrinterName is required.' } -ExitCode 0
  }
  try {
    # Launch official Windows Printing Preferences dialog without blocking Node.js
    Start-Process -FilePath 'rundll32.exe' -ArgumentList @('printui.dll,PrintUIEntry', '/e', '/n', $PrinterName)
    Write-JsonResult -Payload @{ ok = $true; printer = $PrinterName }
  } catch {
    Write-JsonResult -Payload @{ ok = $false; error = $_.Exception.Message } -ExitCode 0
  }
}

# =========================================================================
# ACTION: LIST (Enumerate Windows printers + exact driver capabilities)
# =========================================================================
if ($Action -eq 'list') {
  $spooler = Get-SpoolerState
  if (-not $spooler.running) {
    Write-JsonResult -Payload @{
      supported      = $true
      spoolerRunning = $false
      spoolerStatus  = $spooler.status
      error          = "Windows Print Spooler is currently $($spooler.status). Connect your printer PC or start the Print Spooler service to use Direct Print."
      printers       = @()
    }
  }

  try {
    Load-PrintAssemblies
    $server = New-Object System.Printing.LocalPrintServer
    $defaultName = ''
    try { $defaultName = $server.DefaultPrintQueue.Name } catch { $defaultName = '' }

    $flags = [System.Printing.EnumeratedPrintQueueTypes[]]@(
      [System.Printing.EnumeratedPrintQueueTypes]::Local,
      [System.Printing.EnumeratedPrintQueueTypes]::Connections
    )
    $queues = $server.GetPrintQueues($flags)

    $printerList = New-Object System.Collections.ArrayList
    foreach ($q in $queues) {
      $name = [string]$q.Name
      $driverName = ''
      try { $driverName = [string]$q.QueueDriver.Name } catch { $driverName = '' }
      $portName = ''
      try { $portName = [string]$q.QueuePort.Name } catch { $portName = '' }
      $idText = "$name $driverName"
      # Skip purely virtual non-physical printers in default sorting (still allow if user wants, flag virtual)
      $isVirtual = ($name -match 'OneNote|Microsoft Print to PDF|Microsoft XPS Document Writer|Fax|AnyDesk|Send To')
      $isCanon = ($idText -match 'canon|pixma|g\d{4}')
      $isCanonG4770 = ($idText -match 'g4770|g4070')
      $statusStr = [string]$q.QueueStatus
      $isOffline = $q.IsOffline

      $capsInfo = @{
        mediaTypes           = @()
        qualities            = @()
        paperSizes           = @()
        borderlessOptions    = @()
        recommendedMediaId   = ''
        recommendedMediaNs   = ''
        recommendedQualityId = ''
        recommendedQualityNs = ''
      }
      try {
        $stream = $q.GetPrintCapabilitiesAsXml()
        if ($null -ne $stream) {
          $reader = New-Object System.IO.StreamReader($stream)
          $xmlText = $reader.ReadToEnd()
          $reader.Dispose()
          $stream.Dispose()
          $capsInfo = Parse-CapabilitiesXml -XmlText $xmlText
        }
      } catch {
        # Some virtual/offline queues throw on GetPrintCapabilitiesAsXml; keep graceful defaults
      }

      [void]$printerList.Add(@{
        name                 = $name
        driverName           = $driverName
        portName             = $portName
        isDefault            = ($name -eq $defaultName)
        isVirtual            = $isVirtual
        isCanon              = $isCanon
        isCanonG4770         = $isCanonG4770
        isOffline            = $isOffline
        status               = if ([string]::IsNullOrWhiteSpace($statusStr) -or $statusStr -eq 'None') { 'Ready' } else { $statusStr }
        mediaTypes           = $capsInfo.mediaTypes
        qualities            = $capsInfo.qualities
        paperSizes           = $capsInfo.paperSizes
        recommendedMediaId   = $capsInfo.recommendedMediaId
        recommendedMediaNs   = $capsInfo.recommendedMediaNs
        recommendedQualityId = $capsInfo.recommendedQualityId
        recommendedQualityNs = $capsInfo.recommendedQualityNs
      })
    }

    # Sort: Canon G4770 / physical default printers first, virtual printers last
    $sorted = @($printerList | Sort-Object `
      @{ Expression = { if ($_.isVirtual) { 1 } else { 0 } }; Ascending = $true }, `
      @{ Expression = { if ($_.isCanonG4770) { 0 } elseif ($_.isDefault) { 1 } elseif ($_.isCanon) { 2 } else { 3 } }; Ascending = $true }, `
      @{ Expression = { $_.name }; Ascending = $true }
    )

    Write-JsonResult -Payload @{
      supported      = $true
      spoolerRunning = $true
      defaultPrinter = $defaultName
      printers       = [object[]]@($sorted)
    }
  } catch {
    Write-JsonResult -Payload @{
      supported      = $true
      spoolerRunning = $false
      error          = $_.Exception.Message
      printers       = @()
    }
  }
}

# =========================================================================
# ACTION: PRINT (Direct 1:1 physical-scale 300 DPI XPS + PrintTicket print)
# =========================================================================
if ($Action -eq 'print') {
  $spooler = Get-SpoolerState
  if (-not $spooler.running) {
    Write-JsonResult -Payload @{
      ok    = $false
      error = "Windows Print Spooler is stopped ($($spooler.status)). Start Print Spooler or use Browser Print."
    } -ExitCode 0
  }
  if ([string]::IsNullOrWhiteSpace($PrinterName)) {
    Write-JsonResult -Payload @{ ok = $false; error = 'No printer selected.' } -ExitCode 0
  }
  if ([string]::IsNullOrWhiteSpace($ImagePath) -or -not (Test-Path -LiteralPath $ImagePath)) {
    Write-JsonResult -Payload @{ ok = $false; error = 'Temporary print image file not found.' } -ExitCode 0
  }

  $safeCopies = [math]::Max(1, [math]::Min(20, $Copies))

  try {
    Load-PrintAssemblies
    $server = New-Object System.Printing.LocalPrintServer
    $queue = $server.GetPrintQueue($PrinterName)
    if ($null -eq $queue) {
      Write-JsonResult -Payload @{ ok = $false; error = "Printer '$PrinterName' was not found." } -ExitCode 0
    }

    # Read printer capabilities so we can match exact vendor paper size & feature names
    $capsXmlText = ''
    try {
      $cStream = $queue.GetPrintCapabilitiesAsXml()
      if ($null -ne $cStream) {
        $cReader = New-Object System.IO.StreamReader($cStream)
        $capsXmlText = $cReader.ReadToEnd()
        $cReader.Dispose()
        $cStream.Dispose()
      }
    } catch { }
    $caps = Parse-CapabilitiesXml -XmlText $capsXmlText

    # Start from the printer's current UserPrintTicket XML so driver-specific settings are preserved
    $baseTicket = $queue.UserPrintTicket
    if ($null -eq $baseTicket) {
      $baseTicket = $queue.DefaultPrintTicket
    }
    $ticketXml = New-Object System.Xml.XmlDocument
    if ($null -ne $baseTicket) {
      $tStream = $baseTicket.GetXmlStream()
      $tReader = New-Object System.IO.StreamReader($tStream)
      $ticketXml.LoadXml($tReader.ReadToEnd())
      $tReader.Dispose()
      $tStream.Dispose()
    } else {
      $ticketXml.LoadXml('<psf:PrintTicket version="1" xmlns:psf="http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework" xmlns:psk="http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords"></psf:PrintTicket>')
    }

    # Always force Portrait + Color for ID photo sheets
    Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageOrientation' -OptionLocalName 'Portrait' -OptionNamespaceUri ''
    Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageOutputColor' -OptionLocalName 'Color' -OptionNamespaceUri ''

    # Borderless OFF by default for ID photos (prevents Canon ~3% borderless expansion so 2x2 / 1x1 / Passport stay ruler-exact)
    $blOpt = $null
    if ($caps.borderlessOptions.Count -gt 0) {
      if ($Borderless -eq 1) {
        $blOpt = $caps.borderlessOptions | Where-Object { $_.id -match 'borderless|on|enable' } | Select-Object -First 1
      } else {
        $blOpt = $caps.borderlessOptions | Where-Object { $_.id -match 'none|off|disable' } | Select-Object -First 1
      }
    }
    if ($null -ne $blOpt) {
      Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageBorderless' -OptionLocalName $blOpt.id -OptionNamespaceUri $blOpt.ns
    } elseif ($Borderless -eq 1) {
      Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageBorderless' -OptionLocalName 'Borderless' -OptionNamespaceUri ''
    } else {
      Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageBorderless' -OptionLocalName 'None' -OptionNamespaceUri ''
    }

    # Match exact paper size (A4 / 5R / 4R) from this printer's capabilities
    $matchedSize = Find-MatchingPaperSizeOption -PaperSizes $caps.paperSizes -TargetPaperId $PaperId -TargetWidthMm $WidthMm -TargetHeightMm $HeightMm
    if ($null -ne $matchedSize) {
      Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageMediaSize' -OptionLocalName $matchedSize.id -OptionNamespaceUri $matchedSize.ns
    }

    # Apply requested Glossy / Photo Paper MediaType (skip if '__driver_default__')
    if (-not [string]::IsNullOrWhiteSpace($MediaTypeId) -and $MediaTypeId -ne '__driver_default__') {
      Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName 'PageMediaType' -OptionLocalName $MediaTypeId -OptionNamespaceUri $MediaTypeNs
    }

    # Apply requested High / Photographic OutputQuality (skip if '__driver_default__')
    if (-not [string]::IsNullOrWhiteSpace($QualityId) -and $QualityId -ne '__driver_default__') {
      $qFeatLocal = 'PageOutputQuality'
      if ($caps.qualityFeatureName -match '(^|:)OutputQuality$') { $qFeatLocal = 'OutputQuality' }
      Set-PrintTicketFeatureOption -Doc $ticketXml -FeatureLocalName $qFeatLocal -OptionLocalName $QualityId -OptionNamespaceUri $QualityNs
    }

    # Copies
    Set-PrintTicketCopies -Doc $ticketXml -CopyCount $safeCopies

    # Serialize patched XML into a PrintTicket and validate against the printer driver
    $mem = New-Object System.IO.MemoryStream
    $ticketXml.Save($mem)
    $mem.Position = 0
    $deltaTicket = New-Object System.Printing.PrintTicket($mem)
    $mem.Dispose()

    $validation = $queue.MergeAndValidatePrintTicket($baseTicket, $deltaTicket)
    $finalTicket = $validation.ValidatedPrintTicket

    # Inspect confirmed values for user feedback
    $confirmedXml = New-Object System.Xml.XmlDocument
    $fStream = $finalTicket.GetXmlStream()
    $fReader = New-Object System.IO.StreamReader($fStream)
    $confirmedXml.LoadXml($fReader.ReadToEnd())
    $fReader.Dispose()
    $fStream.Dispose()

    $confirmedMedia = Get-ConfirmedFeatureOption -TicketDoc $confirmedXml -FeatureLocalName 'PageMediaType'
    $confirmedQuality = Get-ConfirmedFeatureOption -TicketDoc $confirmedXml -FeatureLocalName 'PageOutputQuality'
    if ([string]::IsNullOrWhiteSpace($confirmedQuality)) {
      $confirmedQuality = Get-ConfirmedFeatureOption -TicketDoc $confirmedXml -FeatureLocalName 'OutputQuality'
    }
    $confirmedSize = Get-ConfirmedFeatureOption -TicketDoc $confirmedXml -FeatureLocalName 'PageMediaSize'

    # If the driver ignored CopyCount in PrintTicket, repeat FixedPages so exact copies always print
    $pagesToEmit = 1
    $driverCopyCount = if ($null -ne $finalTicket.CopyCount) { [int]$finalTicket.CopyCount } else { 1 }
    if ($safeCopies -gt 1 -and $driverCopyCount -lt $safeCopies) {
      $finalTicket.CopyCount = 1
      $pagesToEmit = $safeCopies
    }

    # Load 300 DPI PNG fully into memory so temp file can be deleted immediately after
    $bmp = New-Object System.Windows.Media.Imaging.BitmapImage
    $bmp.BeginInit()
    $bmp.CacheOption = [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad
    $bmp.UriSource = New-Object System.Uri($ImagePath)
    $bmp.EndInit()
    $bmp.Freeze()

    # Exact physical page size in WPF Device-Independent Pixels (96 DIPs = 1 inch = 25.4 mm)
    $pageWidthDip = ($WidthMm / 25.4) * 96.0
    $pageHeightDip = ($HeightMm / 25.4) * 96.0

    $fixedDoc = New-Object System.Windows.Documents.FixedDocument
    $fixedDoc.DocumentPaginator.PageSize = New-Object System.Windows.Size($pageWidthDip, $pageHeightDip)

    for ($p = 0; $p -lt $pagesToEmit; $p++) {
      $fixedPage = New-Object System.Windows.Documents.FixedPage
      $fixedPage.Width = $pageWidthDip
      $fixedPage.Height = $pageHeightDip
      $fixedPage.Background = [System.Windows.Media.Brushes]::White

      $imgControl = New-Object System.Windows.Controls.Image
      $imgControl.Source = $bmp
      $imgControl.Width = $pageWidthDip
      $imgControl.Height = $pageHeightDip
      $imgControl.Stretch = [System.Windows.Media.Stretch]::Fill
      [System.Windows.Media.RenderOptions]::SetBitmapScalingMode($imgControl, [System.Windows.Media.BitmapScalingMode]::HighQuality)
      [System.Windows.Documents.FixedPage]::SetLeft($imgControl, 0)
      [System.Windows.Documents.FixedPage]::SetTop($imgControl, 0)

      [void]$fixedPage.Children.Add($imgControl)
      $pageSize = New-Object System.Windows.Size($pageWidthDip, $pageHeightDip)
      $fixedPage.Measure($pageSize)
      $fixedPage.Arrange((New-Object System.Windows.Rect(0, 0, $pageWidthDip, $pageHeightDip)))
      $fixedPage.UpdateLayout()

      $pageContent = New-Object System.Windows.Documents.PageContent
      ([System.Windows.Markup.IAddChild]$pageContent).AddChild($fixedPage)
      [void]$fixedDoc.Pages.Add($pageContent)
    }

    # Submit directly to Windows Print Queue (no browser, no dialog!)
    $queue.CurrentJobSettings.Description = $JobName
    $writer = [System.Printing.PrintQueue]::CreateXpsDocumentWriter($queue)
    $writer.Write($fixedDoc, $finalTicket)

    Write-JsonResult -Payload @{
      ok               = $true
      printer          = $PrinterName
      paper            = $PaperId
      copies           = $safeCopies
      confirmedMedia   = $confirmedMedia
      confirmedQuality = $confirmedQuality
      confirmedSize    = $confirmedSize
      borderless       = ($Borderless -eq 1)
    }
  } catch {
    Write-JsonResult -Payload @{
      ok    = $false
      error = $_.Exception.Message
    } -ExitCode 0
  }
}
