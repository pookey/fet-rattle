#!/bin/bash
# Rattle build VM. Usage: builder.sh up | status | ssh [cmd...] | start | stop | destroy
set -euo pipefail
cd "$(dirname "$0")"; [ ! -f local.env ] || . ./local.env   # sets AWS_PROFILE; not in git
export AWS_REGION=eu-west-1 AWS_PAGER=""; S=.builder-state; KEY=$HOME/.ssh/timetable-rattle-builder; N=timetable-rattle-builder
touch $S; . ./$S
save(){ echo "$1=$2" >> $S; eval "$1=$2"; }
tag(){ echo "ResourceType=$1,Tags=[{Key=Name,Value=$N},{Key=Project,Value=timetable}]"; }
ip(){ aws ec2 describe-instances --instance-ids $INSTANCE --query 'Reservations[0].Instances[0].PublicIpAddress' --output text; }
case ${1:-} in
up)
  [ -z "${INSTANCE:-}" ] || { echo "already exists: $INSTANCE"; exit 1; }
  [ -f $KEY ] || ssh-keygen -q -t ed25519 -N '' -C $N -f $KEY
  me=$(curl -fsS https://checkip.amazonaws.com)
  aws ec2 import-key-pair --key-name $N --public-key-material fileb://$KEY.pub --tag-specifications "$(tag key-pair)" >/dev/null; save KEYPAIR $N
  save VPC $(aws ec2 create-vpc --cidr-block 10.77.0.0/24 --tag-specifications "$(tag vpc)" --query Vpc.VpcId --output text)
  save IGW $(aws ec2 create-internet-gateway --tag-specifications "$(tag internet-gateway)" --query InternetGateway.InternetGatewayId --output text)
  aws ec2 attach-internet-gateway --vpc-id $VPC --internet-gateway-id $IGW
  az=$(aws ec2 describe-instance-type-offerings --location-type availability-zone --filters Name=instance-type,Values=m7a.4xlarge --query 'InstanceTypeOfferings[0].Location' --output text)
  save SUBNET $(aws ec2 create-subnet --vpc-id $VPC --cidr-block 10.77.0.0/25 --availability-zone $az --tag-specifications "$(tag subnet)" --query Subnet.SubnetId --output text)
  rt=$(aws ec2 describe-route-tables --filters Name=vpc-id,Values=$VPC --query 'RouteTables[0].RouteTableId' --output text)
  aws ec2 create-route --route-table-id $rt --destination-cidr-block 0.0.0.0/0 --gateway-id $IGW >/dev/null
  save SG $(aws ec2 create-security-group --group-name $N --description "SSH from one address" --vpc-id $VPC --tag-specifications "$(tag security-group)" --query GroupId --output text)
  aws ec2 authorize-security-group-ingress --group-id $SG --protocol tcp --port 22 --cidr $me/32 >/dev/null
  ami=$(aws ssm get-parameter --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id --query Parameter.Value --output text)
  save INSTANCE $(aws ec2 run-instances --image-id $ami --instance-type m7a.4xlarge --key-name $N --user-data file://user-data.sh \
    --network-interfaces "DeviceIndex=0,SubnetId=$SUBNET,Groups=$SG,AssociatePublicIpAddress=true" --metadata-options HttpTokens=required \
    --block-device-mappings 'DeviceName=/dev/sda1,Ebs={VolumeSize=150,VolumeType=gp3,Encrypted=true,DeleteOnTermination=true}' \
    --instance-initiated-shutdown-behavior stop --tag-specifications "$(tag instance)" "$(tag volume)" --query 'Instances[0].InstanceId' --output text)
  aws ec2 wait instance-running --instance-ids $INSTANCE; echo "running $INSTANCE $(ip)";;
status) aws ec2 describe-instances --instance-ids $INSTANCE --query 'Reservations[0].Instances[0].[InstanceId,State.Name,PublicIpAddress,LaunchTime]' --output text;;
ssh) shift; exec ssh -i $KEY -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 ubuntu@$(ip) "$@";;
start) aws ec2 start-instances --instance-ids $INSTANCE >/dev/null; aws ec2 wait instance-running --instance-ids $INSTANCE; ip;;
stop) aws ec2 stop-instances --instance-ids $INSTANCE >/dev/null; aws ec2 wait instance-stopped --instance-ids $INSTANCE; echo stopped;;
destroy)
  if [ -n "${INSTANCE:-}" ]; then aws ec2 terminate-instances --instance-ids $INSTANCE >/dev/null; aws ec2 wait instance-terminated --instance-ids $INSTANCE; fi
  [ -z "${SG:-}" ] || aws ec2 delete-security-group --group-id $SG
  [ -z "${SUBNET:-}" ] || aws ec2 delete-subnet --subnet-id $SUBNET
  [ -z "${IGW:-}" ] || { aws ec2 detach-internet-gateway --internet-gateway-id $IGW --vpc-id $VPC; aws ec2 delete-internet-gateway --internet-gateway-id $IGW; }
  [ -z "${VPC:-}" ] || aws ec2 delete-vpc --vpc-id $VPC
  [ -z "${KEYPAIR:-}" ] || aws ec2 delete-key-pair --key-name $KEYPAIR
  : > $S; echo destroyed;;
*) sed -n 2p "$0"; exit 1;;
esac
